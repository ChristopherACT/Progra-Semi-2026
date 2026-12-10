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
    const DELETABLE_TYPES = ["Image", "Video", "Mod"];

    function canDeletePost(post, user) {
        return !!(user && post && post.user && post.user.id === user.id
            && DELETABLE_TYPES.includes(post.type));
    }

    // Modal de confirmacion con las clases .modal-backdrop / .modal ya existentes.
    // Devuelve una promesa: true si el usuario confirma, false si cancela.
    // Reutilizable: titulo, texto y (opcional) nombre del elemento a eliminar.
    function confirmDialog(title, text, itemTitle) {
        return new Promise(resolve => {
            const backdrop = el("div", "modal-backdrop open");
            backdrop.setAttribute("role", "alertdialog");
            backdrop.setAttribute("aria-modal", "true");
            const modal = el("div", "modal");
            modal.appendChild(el("h2", null, title));
            modal.appendChild(el("p", "modal-text", text));
            if (itemTitle) modal.appendChild(el("p", "modal-text modal-post-title", itemTitle));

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

    function confirmDelete(post) {
        const label = post.type === "Video" ? "este video" : post.type === "Mod" ? "este mod" : "esta foto";
        return confirmDialog(
            post.type === "Mod" ? "Eliminar mod" : "Eliminar publicacion",
            `¿Seguro que quieres eliminar ${label}? Se borraran tambien sus comentarios, ` +
            `me gusta y calificaciones` +
            (post.type === "Mod" ? ", ademas del archivo del mod y su portada. " : ". ") +
            `Esta accion no se puede deshacer.`,
            post.title);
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

    // ---------- Eliminar temas de foro, grupos, servidores y mensajes de chat ----------
    // Solo el creador ve la accion. El backend la valida de nuevo (403 si no es el creador).
    const OWNED_KINDS = {
        thread: {
            path: id => `/forums/threads/${id}`,
            modalTitle: "Eliminar tema",
            text: "¿Seguro que quieres eliminar este tema del foro? Se borraran tambien todas sus respuestas. Esta accion no se puede deshacer.",
            done: "Tema eliminado.",
            forbidden: "No puedes eliminar un tema que no es tuyo.",
            gone: "Ese tema ya no existe.",
            fail: "No se pudo eliminar el tema."
        },
        group: {
            path: id => `/groups/${id}`,
            modalTitle: "Eliminar grupo",
            text: "¿Seguro que quieres eliminar este grupo? Se borraran tambien sus membresias; las publicaciones y servidores asociados se conservaran sin grupo. Esta accion no se puede deshacer.",
            done: "Grupo eliminado.",
            forbidden: "No puedes eliminar un grupo que no creaste.",
            gone: "Ese grupo ya no existe.",
            fail: "No se pudo eliminar el grupo."
        },
        message: {
            path: id => `/chat/messages/${id}`,
            modalTitle: "Eliminar mensaje",
            text: "¿Seguro que quieres eliminar este mensaje? Esta accion no se puede deshacer.",
            done: "Mensaje eliminado.",
            forbidden: "No puedes eliminar un mensaje que no es tuyo.",
            gone: "Ese mensaje ya no existe.",
            fail: "No se pudo eliminar el mensaje."
        },
        server: {
            path: id => `/servers/${id}`,
            modalTitle: "Eliminar servidor",
            text: "¿Seguro que quieres eliminar este servidor? Se borraran tambien sus votos. Esta accion no se puede deshacer.",
            done: "Servidor eliminado.",
            forbidden: "No puedes eliminar un servidor que no publicaste.",
            gone: "Ese servidor ya no existe.",
            fail: "No se pudo eliminar el servidor."
        }
    };

    // ownerId = id del creador/autor que devuelve la API (user.id, createdBy.id, postedBy.id)
    function canDeleteOwned(ownerId, user) {
        return !!(user && ownerId != null && ownerId === user.id);
    }

    // kind: "thread" | "group" | "server" | "message". item: { id, name } (name = titulo/nombre a mostrar).
    // Pide confirmacion y elimina. Devuelve true si se borro (o ya no existia) para que la pagina actualice la UI.
    async function deleteOwned(kind, item) {
        const cfg = OWNED_KINDS[kind];
        if (!cfg) return false;
        if (!(await confirmDialog(cfg.modalTitle, cfg.text, item.name))) return false;
        try {
            await API.request(cfg.path(item.id), { method: "DELETE", auth: true });
            showToast(cfg.done);
            return true;
        } catch (err) {
            const msg = err.status === 403 ? cfg.forbidden
                : err.status === 404 ? cfg.gone
                : err.status === 401 ? "Tu sesion expiro. Inicia sesion de nuevo."
                : (err.message || cfg.fail);
            showToast(msg, true);
            return err.status === 404; // ya no existe: tambien se quita de la pantalla
        }
    }

    // ---------- Mods: utilidades compartidas (mods.js, post.js, profile.js) ----------
    const COVER_EXT = /\.(jpe?g|png|webp)(\?.*)?$/i;

    // Portada = primer archivo de tipo imagen (el archivo del mod es .zip/.rar/.7z o un enlace)
    function modCover(fileUrls) {
        return (fileUrls || []).find(u => COVER_EXT.test(u)) || null;
    }

    function formatSize(bytes) {
        const n = Number(bytes) || 0;
        if (n <= 0) return "";
        if (n >= 1073741824) return (n / 1073741824).toFixed(1) + " GB";
        if (n >= 1048576) return (n / 1048576).toFixed(1) + " MB";
        return Math.max(1, Math.round(n / 1024)) + " KB";
    }

    // Registra la descarga (POST /mods/{id}/download) y arranca el archivo.
    // Archivos locales: <a download> con nombre legible. Enlaces externos: pestana nueva.
    async function downloadMod(mod) {
        const res = await API.request(`/mods/${mod.id}/download`, { method: "POST", auth: true });
        const url = res && res.url;
        if (!url) throw new Error("Este mod no tiene archivo para descargar.");
        if (url.startsWith("/uploads/")) {
            const a = document.createElement("a");
            a.href = safeUrl(url);
            const slug = String(mod.title).toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "") || "mod";
            const ver = mod.version ? "-" + String(mod.version).replace(/[^A-Za-z0-9._-]+/g, "") : "";
            a.download = slug + ver + "." + (res.fileType || "zip");
            document.body.appendChild(a);
            a.click();
            a.remove();
        } else {
            window.open(safeUrl(url), "_blank", "noopener,noreferrer");
        }
    }

    return { modCover, formatSize, downloadMod, requireLogin, setupNavbar, showToast, compact, queryInt, el, showState, POST_TYPE_LABELS,
             canDeletePost, deletePost, confirmDialog, canDeleteOwned, deleteOwned };
})();
