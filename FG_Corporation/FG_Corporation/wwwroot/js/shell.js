// =====================================================
// shell.js — utilidades compartidas por las pantallas
// post.html, profile.html y servers.html.
// Se carga DESPUES de api.js.
// =====================================================

const Shell = (() => {
    let toastTimer;

    // Redirige al login si no hay sesion. Devuelve el usuario actual o null.
    function requireLogin() {
        if (!API.isLoggedIn()) {
            window.location.href = "index.html";
            return null;
        }
        return API.getCurrentUser();
    }

    // Rellena nombre/avatar del navbar y activa el boton "Salir".
    function setupNavbar(user) {
        const name = document.getElementById("navbar-username");
        const avatar = document.getElementById("navbar-avatar");
        if (name) name.textContent = user.username;
        if (avatar) avatar.textContent = user.username.charAt(0).toUpperCase();

        const logout = document.getElementById("logout-btn");
        if (logout) {
            logout.addEventListener("click", () => {
                API.logout();
                window.location.href = "index.html";
            });
        }

        // Secciones del menu que todavia no tienen pantalla
        document.querySelectorAll("[data-soon]").forEach(link => {
            link.addEventListener("click", (e) => {
                e.preventDefault();
                showToast(`${link.dataset.soon} todavia no esta disponible.`);
            });
        });
    }

    function showToast(message, isError = false) {
        const toast = document.getElementById("toast");
        if (!toast) return;
        toast.textContent = message;
        toast.className = "toast show" + (isError ? " error" : "");
        clearTimeout(toastTimer);
        toastTimer = setTimeout(() => toast.classList.remove("show"), 2500);
    }

    // 1200 -> "1.2k"
    function compact(n) {
        n = Number(n) || 0;
        if (n >= 1000000) return (n / 1000000).toFixed(1).replace(/\.0$/, "") + "M";
        if (n >= 1000) return (n / 1000).toFixed(1).replace(/\.0$/, "") + "k";
        return String(n);
    }

    function queryInt(name) {
        const value = parseInt(new URLSearchParams(window.location.search).get(name), 10);
        return Number.isFinite(value) && value > 0 ? value : null;
    }

    // Crea un elemento con clase y texto (textContent => seguro contra XSS)
    function el(tag, className, text) {
        const node = document.createElement(tag);
        if (className) node.className = className;
        if (text !== undefined && text !== null) node.textContent = text;
        return node;
    }

    function showState(container, title, message) {
        container.innerHTML = "";
        const box = el("div", "page-state");
        box.appendChild(el("h3", null, title));
        box.appendChild(el("p", null, message));
        container.appendChild(box);
    }

    const POST_TYPE_LABELS = { Image: "Foto", Video: "Video", Mod: "Mod", Map: "Mapa", Guide: "Guia" };

    // ---------- Eliminar publicaciones (fotos y videos) ----------
    // Solo el autor ve la accion. El backend la valida de nuevo (403 si no es el dueno).
    const DELETABLE_TYPES = ["Image", "Video"];

    function canDeletePost(post, user) {
        return !!(user && post && post.user && post.user.id === user.id
            && DELETABLE_TYPES.includes(post.type));
    }

    // Modal de confirmacion con las clases .modal-backdrop / .modal ya existentes.
    // Devuelve una promesa: true si el usuario confirma, false si cancela.
    function confirmDelete(post) {
        return new Promise(resolve => {
            const backdrop = el("div", "modal-backdrop open");
            backdrop.setAttribute("role", "alertdialog");
            backdrop.setAttribute("aria-modal", "true");
            const modal = el("div", "modal");
            modal.appendChild(el("h2", null, "Eliminar publicacion"));
            const label = post.type === "Video" ? "este video" : "esta foto";
            modal.appendChild(el("p", "modal-text",
                `¿Seguro que quieres eliminar ${label}? Se borraran tambien sus comentarios, ` +
                `me gusta y calificaciones. Esta accion no se puede deshacer.`));
            modal.appendChild(el("p", "modal-text modal-post-title", post.title));

            const actions = el("div", "modal-actions");
            const cancel = el("button", "btn", "Cancelar");
            cancel.type = "button";
            const confirm = el("button", "btn danger", "Eliminar");
            confirm.type = "button";
            actions.appendChild(cancel);
            actions.appendChild(confirm);
            modal.appendChild(actions);
            backdrop.appendChild(modal);
            document.body.appendChild(backdrop);
            cancel.focus();

            const close = (result) => {
                document.removeEventListener("keydown", onKey);
                backdrop.remove();
                resolve(result);
            };
            const onKey = (e) => { if (e.key === "Escape") close(false); };
            document.addEventListener("keydown", onKey);
            cancel.addEventListener("click", () => close(false));
            confirm.addEventListener("click", () => close(true));
            backdrop.addEventListener("click", (e) => { if (e.target === backdrop) close(false); });
        });
    }

    // Pide confirmacion y elimina. Devuelve true si se borro (para que la pagina actualice la UI).
    async function deletePost(post) {
        if (!(await confirmDelete(post))) return false;
        try {
            await API.request(`/posts/${post.id}`, { method: "DELETE", auth: true });
            showToast("Publicacion eliminada.");
            return true;
        } catch (err) {
            const msg = err.status === 403 ? "No puedes eliminar una publicacion que no es tuya."
                : err.status === 404 ? "Esa publicacion ya no existe."
                : (err.message || "No se pudo eliminar la publicacion.");
            showToast(msg, true);
            return err.status === 404; // ya no existe: tambien se quita de la pantalla
        }
    }

    return { requireLogin, setupNavbar, showToast, compact, queryInt, el, showState, POST_TYPE_LABELS,
             canDeletePost, deletePost };
})();
