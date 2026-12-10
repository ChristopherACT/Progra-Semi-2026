// =====================================================
// mods.js — pantalla "Mods"
// Un mod es un Post (Type = Mod) con archivo, version y portada.
// APIs: GET /mods, GET /mods/tags, GET /games, POST /mods/upload,
// POST /posts/upload (portada), POST /mods, POST /mods/{id}/download,
// POST/DELETE /posts/{id}/like, DELETE /posts/{id} (solo el autor).
// =====================================================

document.addEventListener("DOMContentLoaded", async () => {
    const me = Shell.requireLogin();
    if (!me) return;
    Shell.setupNavbar(me);

    const { el, showToast } = Shell;
    const gridEl = document.getElementById("mod-grid");
    const tagsEl = document.getElementById("mod-tags");
    const countEl = document.getElementById("mod-count");
    const moreBtn = document.getElementById("mod-more-btn");
    const searchInput = document.getElementById("mod-search");
    const gameFilter = document.getElementById("mod-game");
    const sortSelect = document.getElementById("mod-sort");

    const PAGE_SIZE = 12;
    const filters = { search: "", gameId: "", tag: "", sort: "recent" };
    let page = 1;
    let total = 0;
    let loaded = [];
    let requestSeq = 0; // descarta respuestas viejas si el usuario cambia filtros rapido

    // ---------- Juegos (filtro + formulario) ----------
    const gameInput = document.getElementById("mod-game-input");
    try {
        const games = await API.request("/games");
        games.forEach(g => {
            [gameFilter, gameInput].forEach(sel => {
                const opt = document.createElement("option");
                opt.value = String(Number(g.id));
                opt.textContent = g.name; // seguro
                sel.appendChild(opt);
            });
        });
    } catch {
        showToast("No se pudieron cargar los juegos.", true);
    }

    // ---------- Etiquetas populares (chips) ----------
    async function loadTags() {
        let tags = [];
        try {
            const q = filters.gameId ? `?gameId=${encodeURIComponent(filters.gameId)}` : "";
            tags = await API.request(`/mods/tags${q}`);
        } catch { /* los chips son opcionales */ }

        // Mantiene visible la etiqueta activa aunque ya no salga en el top
        if (filters.tag && !tags.some(t => t.name === filters.tag)) tags.unshift({ name: filters.tag, count: 0 });

        tagsEl.innerHTML = "";
        if (tags.length === 0) return;

        const all = el("button", "chip" + (filters.tag ? "" : " active"), "Todas");
        all.type = "button";
        all.addEventListener("click", () => { filters.tag = ""; loadTags(); loadMods(true); });
        tagsEl.appendChild(all);

        tags.forEach(t => {
            const chip = el("button", "chip" + (t.name === filters.tag ? " active" : ""), "#" + t.name);
            chip.type = "button";
            chip.addEventListener("click", () => {
                filters.tag = filters.tag === t.name ? "" : t.name;
                loadTags();
                loadMods(true);
            });
            tagsEl.appendChild(chip);
        });
    }

    // ---------- Tarjeta ----------
    function stat(icon, text, title) {
        const s = el("span", "mod-stat");
        s.title = title;
        s.appendChild(el("i", null, icon));
        const t = el("b", null, text);
        s.appendChild(t);
        return { node: s, text: t };
    }

    function buildCard(mod) {
        const card = el("article", "mod-card");

        // Portada o placeholder limpio
        const coverLink = el("a", "mod-cover");
        coverLink.href = `post.html?id=${Number(mod.id)}`;
        coverLink.setAttribute("aria-label", mod.title);
        if (mod.coverUrl) {
            const img = el("img");
            img.src = safeUrl(mod.coverUrl);
            img.alt = "";
            img.loading = "lazy";
            coverLink.appendChild(img);
        } else {
            coverLink.appendChild(el("span", "mod-cover-ph", "MOD"));
        }
        card.appendChild(coverLink);

        const body = el("div", "mod-body");

        const title = el("h3", "mod-title");
        const titleLink = el("a", null, mod.title);
        titleLink.href = `post.html?id=${Number(mod.id)}`;
        title.appendChild(titleLink);
        body.appendChild(title);

        const pills = el("div", "pill-row");
        if (mod.gameName) pills.appendChild(el("span", "pill accent", mod.gameName));
        if (mod.version) pills.appendChild(el("span", "pill", mod.version));
        body.appendChild(pills);

        const by = el("div", "mod-author");
        by.appendChild(document.createTextNode("por "));
        const authorLink = el("a", null, mod.user.username);
        authorLink.href = `profile.html?id=${Number(mod.user.id)}`;
        by.appendChild(authorLink);
        body.appendChild(by);

        body.appendChild(el("p", "mod-desc", mod.description || "Sin descripcion."));

        // Estadisticas: descargas, calificacion, likes
        const stats = el("div", "mod-stats");
        const dl = stat("⬇", Shell.compact(mod.downloadsCount), "Descargas");
        const rating = stat("★",
            mod.ratingsCount > 0 ? `${Number(mod.averageRating).toFixed(1)} (${Shell.compact(mod.ratingsCount)})` : "—",
            "Calificacion");
        stats.appendChild(dl.node);
        stats.appendChild(rating.node);

        const likeBtn = el("button", "mod-like" + (mod.likedByMe ? " liked" : ""));
        likeBtn.type = "button";
        likeBtn.title = "Me gusta";
        const heart = el("i", null, mod.likedByMe ? "♥" : "♡");
        const likeText = el("b", null, Shell.compact(mod.likesCount));
        likeBtn.appendChild(heart);
        likeBtn.appendChild(likeText);
        likeBtn.addEventListener("click", async () => {
            likeBtn.disabled = true;
            try {
                if (mod.likedByMe) {
                    await API.request(`/posts/${mod.id}/like`, { method: "DELETE", auth: true });
                    mod.likedByMe = false;
                    mod.likesCount = Math.max(0, mod.likesCount - 1);
                } else {
                    try {
                        await API.request(`/posts/${mod.id}/like`, { method: "POST", auth: true });
                        mod.likesCount += 1;
                    } catch (err) {
                        if (err.status !== 409) throw err; // ya tenia like: solo sincroniza el estado
                    }
                    mod.likedByMe = true;
                }
                likeBtn.classList.toggle("liked", mod.likedByMe);
                heart.textContent = mod.likedByMe ? "♥" : "♡";
                likeText.textContent = Shell.compact(mod.likesCount);
            } catch (err) {
                showToast(err.message || "No se pudo procesar el me gusta.", true);
            } finally {
                likeBtn.disabled = false;
            }
        });
        stats.appendChild(likeBtn);
        body.appendChild(stats);

        // Acciones: descarga directa y (solo autor) eliminar
        const actions = el("div", "mod-actions");
        const dlBtn = el("button", "btn primary", "Descargar");
        dlBtn.type = "button";
        if (!mod.fileUrl) dlBtn.disabled = true;
        dlBtn.addEventListener("click", async () => {
            dlBtn.disabled = true;
            try {
                await Shell.downloadMod(mod);
                mod.downloadsCount += 1;
                dl.text.textContent = Shell.compact(mod.downloadsCount);
            } catch (err) {
                showToast(err.message || "No se pudo iniciar la descarga.", true);
            } finally {
                dlBtn.disabled = !mod.fileUrl;
            }
        });
        actions.appendChild(dlBtn);

        const asPost = { id: mod.id, type: "Mod", title: mod.title, user: mod.user };
        if (Shell.canDeletePost(asPost, me)) {
            const del = el("button", "btn danger", "Eliminar");
            del.type = "button";
            del.addEventListener("click", async () => {
                del.disabled = true;
                if (await Shell.deletePost(asPost)) {
                    card.remove();
                    loaded = loaded.filter(m => m.id !== mod.id);
                    total = Math.max(0, total - 1);
                    updateCount();
                    if (loaded.length === 0) loadMods(true);
                    else loadTags();
                } else {
                    del.disabled = false;
                }
            });
            actions.appendChild(del);
        }
        body.appendChild(actions);

        card.appendChild(body);
        return card;
    }

    // ---------- Carga de la lista ----------
    function updateCount() {
        countEl.textContent = total > 0 ? `${total.toLocaleString("es")} ${total === 1 ? "mod" : "mods"}` : "";
        moreBtn.hidden = loaded.length >= total;
    }

    function buildQuery() {
        const p = new URLSearchParams();
        if (filters.search) p.set("search", filters.search);
        if (filters.gameId) p.set("gameId", filters.gameId);
        if (filters.tag) p.set("tag", filters.tag);
        p.set("sort", filters.sort);
        p.set("page", String(page));
        p.set("pageSize", String(PAGE_SIZE));
        return p.toString();
    }

    async function loadMods(reset) {
        const seq = ++requestSeq;
        if (reset) {
            page = 1;
            loaded = [];
            total = 0;
            moreBtn.hidden = true;
            countEl.textContent = "";
            Shell.showState(gridEl, "Cargando...", "Un momento por favor.");
        }
        moreBtn.disabled = true;

        try {
            const res = await API.request(`/mods?${buildQuery()}`, { auth: true });
            if (seq !== requestSeq) return;

            total = res.total;
            if (reset) gridEl.innerHTML = "";

            if (total === 0) {
                const filtered = filters.search || filters.gameId || filters.tag;
                Shell.showState(gridEl,
                    filtered ? "Sin resultados" : "Todavia no hay mods",
                    filtered ? "Prueba con otra busqueda o quita algun filtro." : "Se el primero en subir un mod.");
                updateCount();
                return;
            }

            res.items.forEach(m => { loaded.push(m); gridEl.appendChild(buildCard(m)); });
            updateCount();
        } catch (err) {
            if (seq !== requestSeq) return;
            if (reset) Shell.showState(gridEl, "No se pudieron cargar los mods", err.message || "Intenta de nuevo.");
            else showToast(err.message || "No se pudieron cargar mas mods.", true);
        } finally {
            if (seq === requestSeq) moreBtn.disabled = false;
        }
    }

    // ---------- Filtros ----------
    let searchTimer;
    searchInput.addEventListener("input", () => {
        clearTimeout(searchTimer);
        searchTimer = setTimeout(() => {
            const value = searchInput.value.trim();
            if (value === filters.search) return;
            filters.search = value;
            loadMods(true);
        }, 300);
    });
    gameFilter.addEventListener("change", () => {
        filters.gameId = gameFilter.value;
        filters.tag = "";
        loadTags();
        loadMods(true);
    });
    sortSelect.addEventListener("change", () => { filters.sort = sortSelect.value; loadMods(true); });
    moreBtn.addEventListener("click", () => { page += 1; loadMods(false); });

    // =================================================
    // Modal: subir mod
    // =================================================
    const MAX_COVER_BYTES = 10 * 1024 * 1024;   // igual que el backend (fotos)
    const MAX_MOD_BYTES = 200 * 1024 * 1024;    // Uploads:MaxModSizeMB (200 por defecto)
    const COVER_EXT = ["jpg", "jpeg", "png", "webp"];
    const MOD_EXT = ["zip", "rar", "7z"];
    const MAX_TAGS = 8;
    const TAG_RE = /^[\p{L}\p{N}_-]{1,30}$/u;

    const modal = document.getElementById("mod-modal");
    const form = document.getElementById("mod-form");
    const alertEl = document.getElementById("mod-alert");
    const submitBtn = document.getElementById("mod-submit");
    const coverDrop = document.getElementById("cover-dropzone");
    const coverInput = document.getElementById("cover-input");
    const coverPreview = document.getElementById("cover-preview");
    const modDrop = document.getElementById("mod-dropzone");
    const modInput = document.getElementById("mod-file-input");
    const modChip = document.getElementById("mod-file-chip");
    const fileBox = document.getElementById("mod-file-box");
    const linkBox = document.getElementById("mod-link-box");
    const linkInput = document.getElementById("mod-link");
    const sourceBtns = document.querySelectorAll("#mod-source-switch [data-source]");

    let coverFile = null;
    let coverPreviewUrl = null;
    let modFile = null;
    let source = "file";
    let submitting = false;

    function showError(msg) { alertEl.textContent = msg; alertEl.className = "alert error"; } // textContent: seguro
    function hideError() { alertEl.textContent = ""; alertEl.className = "alert"; }
    const extOf = (file) => (file.name.split(".").pop() || "").toLowerCase();

    function setSource(src) {
        source = src;
        fileBox.hidden = src !== "file";
        linkBox.hidden = src !== "link";
        sourceBtns.forEach(b => b.classList.toggle("primary", b.dataset.source === src));
        hideError();
    }

    function clearCover() {
        if (coverPreviewUrl) URL.revokeObjectURL(coverPreviewUrl);
        coverPreviewUrl = null;
        coverFile = null;
        coverPreview.innerHTML = "";
        coverDrop.hidden = false;
    }

    function setCover(file) {
        if (!file) return;
        if (!COVER_EXT.includes(extOf(file))) { showError("La portada debe ser .jpg, .png o .webp."); return; }
        if (file.size > MAX_COVER_BYTES) { showError("La portada supera los 10 MB."); return; }
        hideError();
        clearCover();
        coverFile = file;
        coverPreviewUrl = URL.createObjectURL(file);

        const thumb = el("div", "upload-thumb");
        const img = el("img");
        img.src = coverPreviewUrl;
        img.alt = "";
        const rm = el("button", "upload-thumb-remove", "✕");
        rm.type = "button";
        rm.title = "Quitar portada";
        rm.setAttribute("aria-label", "Quitar portada");
        rm.addEventListener("click", clearCover);
        thumb.appendChild(img);
        thumb.appendChild(rm);
        coverPreview.appendChild(thumb);
        coverDrop.hidden = true;
    }

    function clearModFile() {
        modFile = null;
        modChip.innerHTML = "";
        modChip.hidden = true;
        modDrop.hidden = false;
    }

    function setModFile(file) {
        if (!file) return;
        if (!MOD_EXT.includes(extOf(file))) { showError("El mod debe ser un archivo .zip, .rar o .7z."); return; }
        if (file.size > MAX_MOD_BYTES) { showError(`El archivo supera los ${MAX_MOD_BYTES / (1024 * 1024)} MB.`); return; }
        hideError();
        clearModFile();
        modFile = file;

        modChip.appendChild(el("span", "mod-file-name", file.name));
        modChip.appendChild(el("span", "muted", Shell.formatSize(file.size)));
        const rm = el("button", "btn", "Quitar");
        rm.type = "button";
        rm.addEventListener("click", clearModFile);
        modChip.appendChild(rm);
        modChip.hidden = false;
        modDrop.hidden = true;
    }

    function wireDropzone(zone, input, handler) {
        zone.addEventListener("click", () => input.click());
        input.addEventListener("change", () => { handler(input.files[0]); input.value = ""; });
        ["dragenter", "dragover"].forEach(ev => zone.addEventListener(ev, (e) => { e.preventDefault(); zone.classList.add("dragover"); }));
        ["dragleave", "drop"].forEach(ev => zone.addEventListener(ev, (e) => { e.preventDefault(); zone.classList.remove("dragover"); }));
        zone.addEventListener("drop", (e) => handler(e.dataTransfer.files[0]));
    }
    wireDropzone(coverDrop, coverInput, setCover);
    wireDropzone(modDrop, modInput, setModFile);
    // Evita que el navegador abra el archivo si se suelta fuera de las zonas
    modal.addEventListener("dragover", (e) => e.preventDefault());
    modal.addEventListener("drop", (e) => e.preventDefault());
    sourceBtns.forEach(b => b.addEventListener("click", () => setSource(b.dataset.source)));

    function openModal() {
        hideError();
        modal.classList.add("open");
        document.getElementById("mod-title").focus();
    }
    function closeModal() {
        if (submitting) return;
        modal.classList.remove("open");
        form.reset();
        clearCover();
        clearModFile();
        setSource("file");
        hideError();
    }

    document.getElementById("add-mod-btn").addEventListener("click", openModal);
    document.getElementById("mod-cancel").addEventListener("click", closeModal);
    modal.addEventListener("click", (e) => { if (e.target === modal) closeModal(); });
    document.addEventListener("keydown", (e) => { if (e.key === "Escape" && modal.classList.contains("open")) closeModal(); });

    function parseTags(raw) {
        const out = [];
        for (const part of raw.split(",")) {
            const t = part.trim().replace(/^#+/, "").toLowerCase();
            if (!t) continue;
            if (!TAG_RE.test(t)) return { error: `Etiqueta invalida: "${part.trim()}". Usa letras, numeros, - o _ (max. 30).` };
            if (!out.includes(t)) out.push(t);
        }
        if (out.length > MAX_TAGS) return { error: `Maximo ${MAX_TAGS} etiquetas.` };
        return { tags: out };
    }

    form.addEventListener("submit", async (e) => {
        e.preventDefault();
        if (submitting) return;

        const title = document.getElementById("mod-title").value.trim();
        const gameId = gameInput.value;
        const version = document.getElementById("mod-version").value.trim();
        const description = document.getElementById("mod-desc").value.trim();
        const notes = document.getElementById("mod-notes").value.trim();

        if (!title) return showError("Escribe un titulo.");
        if (!gameId) return showError("Elige el juego compatible.");
        if (!version) return showError("Indica la version del mod (ej. v1.0).");

        const parsed = parseTags(document.getElementById("mod-tags-input").value);
        if (parsed.error) return showError(parsed.error);

        let linkUrl = null;
        if (source === "file") {
            if (!modFile) return showError("Elige el archivo del mod (.zip, .rar o .7z).");
        } else {
            try {
                const u = new URL(linkInput.value.trim());
                if (u.protocol !== "https:") throw new Error();
                linkUrl = u.href;
            } catch {
                return showError("Pega un enlace https valido para descargar el mod.");
            }
        }

        hideError();
        submitting = true;
        submitBtn.disabled = true;

        try {
            const body = {
                title,
                gameId: Number(gameId),
                version,
                description: description || null,
                installNotes: notes || null,
                tags: parsed.tags
            };

            if (coverFile) {
                submitBtn.textContent = "Subiendo portada...";
                body.coverUrl = (await API.upload("/posts/upload", coverFile)).url;
            }
            if (source === "file") {
                submitBtn.textContent = "Subiendo mod...";
                body.fileUrl = (await API.upload("/mods/upload", modFile)).url;
            } else {
                body.fileUrl = linkUrl;
            }

            submitBtn.textContent = "Publicando...";
            await API.request("/mods", { method: "POST", auth: true, body });

            submitting = false;
            closeModal();
            showToast("Mod publicado.");

            // Vuelve a la lista completa, ordenada por recientes, para ver el mod nuevo
            filters.search = "";
            filters.gameId = "";
            filters.tag = "";
            filters.sort = "recent";
            searchInput.value = "";
            gameFilter.value = "";
            sortSelect.value = "recent";
            loadTags();
            loadMods(true);
        } catch (err) {
            showError(err.message || "No se pudo publicar el mod.");
        } finally {
            submitting = false;
            submitBtn.disabled = false;
            submitBtn.textContent = "Publicar mod";
        }
    });

    loadTags();
    loadMods(true);
});
