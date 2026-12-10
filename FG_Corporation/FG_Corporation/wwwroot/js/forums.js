// =====================================================
// forums.js — pantalla "Foros"
// APIs: GET /forums/categories, GET /forums/threads,
//       GET /forums/threads/{id}, POST /forums/threads,
//       POST /forums/threads/{id}/replies
// =====================================================

document.addEventListener("DOMContentLoaded", async () => {
    const me = Shell.requireLogin();
    if (!me) return;
    Shell.setupNavbar(me);

    const { el, showToast } = Shell;
    const listView = document.getElementById("forum-list-view");
    const threadView = document.getElementById("forum-thread-view");
    const listEl = document.getElementById("forum-list");
    const filtersEl = document.getElementById("forum-filters");
    const countEl = document.getElementById("forum-count");

    let categories = [];
    let threads = [];
    let currentFilter = 0; // 0 = Todos, si no el Id de la categoria

    function formatDate(value) {
        // La API devuelve fechas UTC sin "Z": se fuerza para que el navegador las pase a hora local
        const iso = /Z|[+-]\d\d:\d\d$/.test(value) ? value : value + "Z";
        return new Date(iso).toLocaleString("es", { dateStyle: "medium", timeStyle: "short" });
    }

    function handleAuthError(err) {
        if (err.status !== 401) return false;
        showToast("Tu sesion expiro. Inicia sesion de nuevo.", true);
        setTimeout(() => { window.location.href = "index.html"; }, 1200);
        return true;
    }

    // ---------- Filtros por categoria (se aplican en el cliente) ----------
    function renderFilters() {
        filtersEl.innerHTML = "";
        [{ id: 0, name: "Todos" }, ...categories].forEach(c => {
            const chip = el("button", "chip" + (c.id === currentFilter ? " active" : ""), c.name);
            chip.type = "button";
            chip.addEventListener("click", () => {
                currentFilter = c.id;
                renderFilters();
                renderList();
            });
            filtersEl.appendChild(chip);
        });
    }

    // ---------- Lista de temas ----------
    function buildRow(t) {
        const row = el("div", "server-row");
        row.style.cursor = "pointer";
        row.appendChild(el("div", "group-avatar", (t.user.username.charAt(0) || "?").toUpperCase()));

        const main = el("div", "server-main");
        const name = el("div", "server-name");
        name.appendChild(el("span", "s-title", t.title));
        name.appendChild(el("span", "pill", t.categoryName));
        main.appendChild(name);
        main.appendChild(el("div", "group-by", `Por ${t.user.username} · ${formatDate(t.createdAt)}`));
        row.appendChild(main);

        const meta = el("div", "server-meta");
        meta.appendChild(el("b", null, `${t.repliesCount.toLocaleString("es")} ${t.repliesCount === 1 ? "respuesta" : "respuestas"}`));
        const open = el("button", "btn", "Ver");
        open.type = "button";
        meta.appendChild(open);
        if (Shell.canDeleteOwned(t.user.id, me)) {
            const del = el("button", "btn danger", "Eliminar");
            del.type = "button";
            del.addEventListener("click", async (e) => {
                e.stopPropagation(); // no abrir el tema al pulsar Eliminar
                del.disabled = true;
                if (await Shell.deleteOwned("thread", { id: t.id, name: t.title })) {
                    threads = threads.filter(x => x.id !== t.id);
                    renderList();
                } else {
                    del.disabled = false;
                }
            });
            meta.appendChild(del);
        }
        row.appendChild(meta);

        row.addEventListener("click", () => showThread(t.id, true));
        return row;
    }

    function renderList() {
        const visible = currentFilter === 0 ? threads : threads.filter(t => t.categoryId === currentFilter);
        listEl.innerHTML = "";
        countEl.textContent = threads.length === 0 ? ""
            : `${visible.length} ${visible.length === 1 ? "tema" : "temas"}`;

        if (visible.length === 0) {
            if (threads.length === 0) Shell.showState(listEl, "Sin temas", "Todavia no hay temas. ¡Crea el primero!");
            else Shell.showState(listEl, "Sin temas", "Todavia no hay temas en esta categoria.");
            return;
        }
        visible.forEach(t => listEl.appendChild(buildRow(t)));
    }

    async function load() {
        Shell.showState(listEl, "Cargando...", "Un momento por favor.");
        try {
            [categories, threads] = await Promise.all([
                API.request("/forums/categories"),
                API.request("/forums/threads")
            ]);
            renderFilters();
            renderList();
        } catch (err) {
            renderFilters();
            countEl.textContent = "";
            Shell.showState(listEl, "No se pudieron cargar los foros", err.message || "Intenta de nuevo.");
        }
    }

    // ---------- Detalle de un tema ----------
    const titleEl = document.getElementById("thread-title");
    const subEl = document.getElementById("thread-sub");
    const postsEl = document.getElementById("thread-posts");
    const replyForm = document.getElementById("reply-form");
    const replyAlert = document.getElementById("reply-alert");
    const replyContent = document.getElementById("reply-content");
    const replySubmit = document.getElementById("reply-submit");
    let currentThread = null;

    function postNode(p) {
        const box = el("div", "forum-post");
        const item = el("div", "comment-item");
        item.appendChild(el("div", "avatar-badge", (p.user.username.charAt(0) || "?").toUpperCase()));
        const body = el("div");
        const head = el("div", "c-user", p.user.username);
        head.appendChild(el("span", "c-date", formatDate(p.createdAt)));
        body.appendChild(head);
        body.appendChild(el("div", "c-text", p.content)); // textContent: seguro
        item.appendChild(body);
        box.appendChild(item);
        return box;
    }

    function updateSub() {
        const n = currentThread.repliesCount;
        subEl.textContent = `${currentThread.categoryName} · ${n.toLocaleString("es")} ${n === 1 ? "respuesta" : "respuestas"}`;
    }

    function showList(push) {
        threadView.hidden = true;
        listView.hidden = false;
        currentThread = null;
        removeThreadDeleteBtn();
        if (push) history.pushState(null, "", "forums.html");
        load();
    }

    // Boton "Eliminar" del detalle: solo existe si el usuario es el autor del tema
    function removeThreadDeleteBtn() {
        const old = document.getElementById("thread-delete-btn");
        if (old) old.remove();
    }

    function addThreadDeleteBtn(thread) {
        removeThreadDeleteBtn();
        if (!Shell.canDeleteOwned(thread.user.id, me)) return;
        const del = el("button", "btn danger", "Eliminar tema");
        del.type = "button";
        del.id = "thread-delete-btn";
        del.addEventListener("click", async () => {
            del.disabled = true;
            if (await Shell.deleteOwned("thread", { id: thread.id, name: thread.title })) {
                showList(true); // vuelve a la lista (la recarga sin el tema borrado)
            } else {
                del.disabled = false;
            }
        });
        threadView.querySelector(".page-head").appendChild(del);
    }

    async function showThread(id, push) {
        listView.hidden = true;
        threadView.hidden = false;
        removeThreadDeleteBtn();
        replyAlert.className = "alert";
        replyAlert.textContent = "";
        replyContent.value = "";
        titleEl.textContent = "";
        subEl.textContent = "";
        replyForm.hidden = true;
        document.getElementById("reply-title").hidden = true;
        Shell.showState(postsEl, "Cargando...", "Un momento por favor.");
        if (push) history.pushState(null, "", `forums.html?thread=${id}`);

        try {
            currentThread = await API.request(`/forums/threads/${id}`);
            titleEl.textContent = currentThread.title;
            updateSub();
            addThreadDeleteBtn(currentThread);
            postsEl.innerHTML = "";
            currentThread.posts.forEach(p => postsEl.appendChild(postNode(p)));
            replyForm.hidden = false;
            document.getElementById("reply-title").hidden = false;
        } catch (err) {
            const msg = err.status === 404 ? "Ese tema ya no existe." : (err.message || "Intenta de nuevo.");
            Shell.showState(postsEl, "No se pudo cargar el tema", msg);
        }
    }

    document.getElementById("forum-back").addEventListener("click", () => showList(true));
    window.addEventListener("popstate", () => {
        const id = Shell.queryInt("thread");
        if (id) showThread(id, false); else showList(false);
    });

    function showReplyError(message) {
        replyAlert.textContent = message; // textContent: seguro
        replyAlert.className = "alert error";
    }

    replyForm.addEventListener("submit", async (e) => {
        e.preventDefault();
        if (!currentThread) return;
        const content = replyContent.value.trim();
        if (!content) return showReplyError("Escribe tu respuesta.");
        if (content.length > 2000) return showReplyError("La respuesta no puede pasar de 2000 caracteres.");

        replySubmit.disabled = true;
        try {
            const created = await API.request(`/forums/threads/${currentThread.id}/replies`, {
                method: "POST", auth: true, body: { content }
            });
            currentThread.posts.push(created);
            currentThread.repliesCount += 1;
            postsEl.appendChild(postNode(created));
            updateSub();
            replyContent.value = "";
            replyAlert.className = "alert";
            replyAlert.textContent = "";
            showToast("Respuesta publicada.");
        } catch (err) {
            if (!handleAuthError(err)) showReplyError(err.message || "No se pudo publicar la respuesta.");
        } finally {
            replySubmit.disabled = false;
        }
    });

    // ---------- Modal: nuevo tema ----------
    const modal = document.getElementById("thread-modal");
    const form = document.getElementById("thread-form");
    const alertEl = document.getElementById("thread-alert");
    const submit = document.getElementById("thread-submit");
    const categorySelect = document.getElementById("thr-category");

    function openModal() {
        if (categories.length === 0) return showToast("No hay categorias disponibles.", true);
        categorySelect.innerHTML = "";
        categories.forEach(c => {
            const opt = el("option", null, c.name);
            opt.value = c.id;
            categorySelect.appendChild(opt);
        });
        if (currentFilter !== 0) categorySelect.value = String(currentFilter);
        alertEl.className = "alert";
        alertEl.textContent = "";
        modal.classList.add("open");
        document.getElementById("thr-title").focus();
    }
    function closeModal() {
        modal.classList.remove("open");
        form.reset();
    }

    document.getElementById("add-thread-btn").addEventListener("click", openModal);
    document.getElementById("thread-cancel").addEventListener("click", closeModal);
    modal.addEventListener("click", (e) => { if (e.target === modal) closeModal(); });
    document.addEventListener("keydown", (e) => { if (e.key === "Escape") closeModal(); });

    function showError(message) {
        alertEl.textContent = message; // textContent: seguro
        alertEl.className = "alert error";
    }

    form.addEventListener("submit", async (e) => {
        e.preventDefault();
        const categoryId = parseInt(categorySelect.value, 10);
        const title = document.getElementById("thr-title").value.trim();
        const content = document.getElementById("thr-content").value.trim();

        if (!categoryId) return showError("Elige una categoria.");
        if (!title) return showError("Escribe el titulo del tema.");
        if (title.length > 150) return showError("El titulo no puede pasar de 150 caracteres.");
        if (!content) return showError("Escribe el mensaje del tema.");
        if (content.length > 2000) return showError("El mensaje no puede pasar de 2000 caracteres.");

        submit.disabled = true;
        try {
            const created = await API.request("/forums/threads", {
                method: "POST", auth: true, body: { categoryId, title, content }
            });
            closeModal();
            showToast("Tema publicado.");
            showThread(created.id, true);
        } catch (err) {
            if (!handleAuthError(err)) showError(err.message || "No se pudo publicar el tema.");
        } finally {
            submit.disabled = false;
        }
    });

    // ---------- Inicio: lista o tema directo (?thread=ID) ----------
    const initialId = Shell.queryInt("thread");
    if (initialId) {
        showThread(initialId, false);
        // Se cargan tambien las categorias/temas para el boton "Volver" y el modal
        API.request("/forums/categories").then(c => { categories = c; }).catch(() => {});
    } else {
        load();
    }
});
