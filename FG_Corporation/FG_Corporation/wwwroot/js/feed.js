// =====================================================
// feed.js — feed vertical estilo Instagram
// =====================================================

document.addEventListener("DOMContentLoaded", () => {
    if (!API.isLoggedIn()) {
        window.location.href = "index.html";
        return;
    }

    const user = API.getCurrentUser();
    const container = document.getElementById("feed-container");
    const toast = document.getElementById("toast");

    let currentType = "Image";

    // ---------- Navbar ----------
    document.getElementById("navbar-username").textContent = user.username;
    document.getElementById("navbar-avatar").textContent = user.username.charAt(0).toUpperCase();

    document.getElementById("logout-btn").addEventListener("click", () => {
        API.logout();
        window.location.href = "index.html";
    });

    const tabs = document.querySelectorAll("#type-tabs .navbar-tab");
    tabs.forEach(tab => {
        tab.addEventListener("click", () => {
            tabs.forEach(t => t.classList.remove("active"));
            tab.classList.add("active");
            currentType = tab.dataset.type;
            loadFeed();
        });
    });

    // ---------- Toast ----------
    let toastTimer;
    function showToast(message, isError = false) {
        toast.textContent = message;
        toast.className = "toast show" + (isError ? " error" : "");
        clearTimeout(toastTimer);
        toastTimer = setTimeout(() => toast.classList.remove("show"), 2500);
    }

    function renderState(icon, title, message) {
        container.innerHTML = `
      <div class="feed-state">
        <div class="icon">${icon}</div>
        <h3>${title}</h3>
        <p>${message}</p>
      </div>`;
    }

    // ---------- Crear publicacion (modal) ----------
    const MAX_IMAGES = 10;                  // limite del cliente, ajustalo si quieres
    const MAX_BYTES = 10 * 1024 * 1024;     // igual que el backend
    const ALLOWED_EXT = ["jpg", "jpeg", "png", "webp"];
    const MIME_EXT = { "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp" };

    const postModal = document.getElementById("post-modal");
    const postForm = document.getElementById("post-form");
    const postAlert = document.getElementById("post-alert");
    const dropzone = document.getElementById("post-dropzone");
    const fileInput = document.getElementById("post-file-input");
    const previewsEl = document.getElementById("post-previews");
    const titleInput = document.getElementById("post-title");
    const descInput = document.getElementById("post-desc");
    const gameSelect = document.getElementById("post-game");
    const spoilerCheck = document.getElementById("post-spoiler");
    const submitBtn = document.getElementById("post-submit");

    // --- Video (estado del modal) ---
    const MAX_VIDEO_BYTES = 100 * 1024 * 1024;
    const VIDEO_EXT = ["mp4", "webm"];
    const typeBtns = document.querySelectorAll("#post-type-switch [data-ptype]");
    const sourceBtns = document.querySelectorAll("#video-source-switch [data-source]");
    const photoSection = document.getElementById("photo-section");
    const videoSection = document.getElementById("video-section");
    const videoFileBox = document.getElementById("video-file-box");
    const videoLinkBox = document.getElementById("video-link-box");
    const videoDropzone = document.getElementById("video-dropzone");
    const videoInput = document.getElementById("video-file-input");
    const videoPreviewEl = document.getElementById("video-preview");
    const videoLinkInput = document.getElementById("video-link");

    let postType = "Image";     // "Image" | "Video"
    let videoSource = "file";   // "file" | "link"
    let videoFile = null;
    let videoPreviewUrl = null;

    let selected = [];        // [{ file, previewUrl }]
    let gamesLoaded = false;
    let submitting = false;

    function showPostAlert(msg) {
        postAlert.textContent = msg;
        postAlert.className = "alert error";
    }
    function hidePostAlert() {
        postAlert.textContent = "";
        postAlert.className = "alert";
    }

    async function loadGames() {
        if (gamesLoaded) return;
        try {
            const games = await API.request("/games");
            games.forEach(g => {
                const opt = document.createElement("option");
                opt.value = String(Number(g.id));
                opt.textContent = g.name; // seguro
                gameSelect.appendChild(opt);
            });
            gamesLoaded = true;
        } catch (err) {
            showToast("No se pudieron cargar los juegos.", true);
        }
    }

    function openPostModal() {
        hidePostAlert();
        postModal.classList.add("open");
        loadGames();
        titleInput.focus();
    }

    function closePostModal() {
        if (submitting) return;
        postModal.classList.remove("open");
        selected.forEach(s => URL.revokeObjectURL(s.previewUrl));
        selected = [];
        renderPreviews();
        postForm.reset();
        clearVideo();
        setPostType("Image");
        setVideoSource("file");
        hidePostAlert();
    }

    // Valida y normaliza (los archivos pegados a veces vienen sin extension util)
    function normalizeFile(file) {
        const nameExt = (file.name.split(".").pop() || "").toLowerCase();
        const ext = MIME_EXT[file.type] || (ALLOWED_EXT.includes(nameExt) ? nameExt : null);
        if (!ext) return { error: "Solo se permiten .jpg, .png o .webp." };
        if (file.size > MAX_BYTES) return { error: `"${file.name}" supera los 10 MB.` };
        const ok = ALLOWED_EXT.includes(nameExt) ? file : new File([file], `imagen-${Date.now()}.${ext}`, { type: file.type });
        return { file: ok };
    }

    function addFiles(fileList) {
        let rejected = null;
        for (const f of Array.from(fileList)) {
            if (selected.length >= MAX_IMAGES) { rejected = `Maximo ${MAX_IMAGES} imagenes por publicacion.`; break; }
            const r = normalizeFile(f);
            if (r.error) { rejected = r.error; continue; }
            selected.push({ file: r.file, previewUrl: URL.createObjectURL(r.file) });
        }
        if (rejected) showPostAlert(rejected); else hidePostAlert();
        renderPreviews();
    }

    function renderPreviews() {
        previewsEl.innerHTML = "";
        selected.forEach((item) => {
            const thumb = document.createElement("div");
            thumb.className = "upload-thumb";

            const img = document.createElement("img");
            img.src = item.previewUrl;
            img.alt = "";

            const rm = document.createElement("button");
            rm.type = "button";
            rm.className = "upload-thumb-remove";
            rm.title = "Quitar imagen";
            rm.setAttribute("aria-label", "Quitar imagen");
            rm.textContent = "✕";
            rm.addEventListener("click", () => {
                URL.revokeObjectURL(item.previewUrl);
                selected.splice(selected.indexOf(item), 1);
                renderPreviews();
            });

            thumb.appendChild(img);
            thumb.appendChild(rm);
            previewsEl.appendChild(thumb);
        });
    }

    // ---------- Video: pestanas, archivo y enlace ----------
    function setPostType(type) {
        postType = type;
        photoSection.hidden = type !== "Image";
        videoSection.hidden = type !== "Video";
        typeBtns.forEach(b => b.classList.toggle("primary", b.dataset.ptype === type));
        hidePostAlert();
    }

    function setVideoSource(src) {
        videoSource = src;
        videoFileBox.hidden = src !== "file";
        videoLinkBox.hidden = src !== "link";
        sourceBtns.forEach(b => b.classList.toggle("primary", b.dataset.source === src));
        hidePostAlert();
    }

    function clearVideo() {
        if (videoPreviewUrl) URL.revokeObjectURL(videoPreviewUrl);
        videoPreviewUrl = null;
        videoFile = null;
        videoPreviewEl.innerHTML = "";
        videoDropzone.hidden = false;
    }

    function setVideoFile(file) {
        if (!file) return;
        const ext = (file.name.split(".").pop() || "").toLowerCase();
        if (!VIDEO_EXT.includes(ext)) { showPostAlert("Solo se permiten .mp4 o .webm."); return; }
        if (file.size > MAX_VIDEO_BYTES) { showPostAlert("El video supera los 100 MB."); return; }

        hidePostAlert();
        clearVideo();
        videoFile = file;
        videoPreviewUrl = URL.createObjectURL(file);

        const v = document.createElement("video");
        v.src = videoPreviewUrl;
        v.controls = true;
        v.preload = "metadata";
        v.playsInline = true;

        const rm = document.createElement("button");
        rm.type = "button";
        rm.className = "btn";
        rm.textContent = "Quitar video";
        rm.addEventListener("click", clearVideo);

        videoPreviewEl.appendChild(v);
        videoPreviewEl.appendChild(rm);
        videoDropzone.hidden = true;
    }

    typeBtns.forEach(b => b.addEventListener("click", () => setPostType(b.dataset.ptype)));
    sourceBtns.forEach(b => b.addEventListener("click", () => setVideoSource(b.dataset.source)));

    videoDropzone.addEventListener("click", () => videoInput.click());
    videoInput.addEventListener("change", () => { setVideoFile(videoInput.files[0]); videoInput.value = ""; });
    ["dragenter", "dragover"].forEach(ev => videoDropzone.addEventListener(ev, (e) => {
        e.preventDefault();
        videoDropzone.classList.add("dragover");
    }));
    ["dragleave", "drop"].forEach(ev => videoDropzone.addEventListener(ev, (e) => {
        e.preventDefault();
        videoDropzone.classList.remove("dragover");
    }));
    videoDropzone.addEventListener("drop", (e) => setVideoFile(e.dataTransfer.files[0]));

    document.getElementById("new-post-btn").addEventListener("click", openPostModal);
    document.getElementById("post-cancel").addEventListener("click", closePostModal);
    postModal.addEventListener("click", (e) => { if (e.target === postModal) closePostModal(); });
    document.addEventListener("keydown", (e) => { if (e.key === "Escape" && postModal.classList.contains("open")) closePostModal(); });

    // Seleccionar archivos
    dropzone.addEventListener("click", () => fileInput.click());
    fileInput.addEventListener("change", () => { addFiles(fileInput.files); fileInput.value = ""; });

    // Drag & Drop
    ["dragenter", "dragover"].forEach(ev => dropzone.addEventListener(ev, (e) => {
        e.preventDefault();
        dropzone.classList.add("dragover");
    }));
    ["dragleave", "drop"].forEach(ev => dropzone.addEventListener(ev, (e) => {
        e.preventDefault();
        dropzone.classList.remove("dragover");
    }));
    dropzone.addEventListener("drop", (e) => addFiles(e.dataTransfer.files));
    // Evita que el navegador abra la imagen si se suelta fuera de la zona
    postModal.addEventListener("dragover", (e) => e.preventDefault());
    postModal.addEventListener("drop", (e) => e.preventDefault());

    // Pegar (Ctrl+V), solo con el modal abierto
    document.addEventListener("paste", (e) => {
        if (!postModal.classList.contains("open")) return;
        if (postType !== "Image") return;
        const files = Array.from(e.clipboardData?.files || []).filter(f => f.type.startsWith("image/"));
        if (files.length === 0) return; // texto normal: no interferir
        e.preventDefault();
        addFiles(files);
    });

    // Enviar: foto -> sube cada imagen; video -> sube el archivo o usa el enlace
    postForm.addEventListener("submit", async (e) => {
        e.preventDefault();
        if (submitting) return;

        const title = titleInput.value.trim();
        if (!title) { showPostAlert("Escribe un titulo."); return; }

        const isVideo = postType === "Video";
        let linkUrl = null;

        if (isVideo) {
            if (videoSource === "file") {
                if (!videoFile) { showPostAlert("Elige un video .mp4 o .webm."); return; }
            } else {
                const parsed = parseVideoLink(videoLinkInput.value);
                if (!parsed) { showPostAlert("Pega un enlace https valido de YouTube, Twitch Clips o Medal.tv."); return; }
                linkUrl = parsed.url;
            }
        } else if (selected.length === 0) {
            showPostAlert("Agrega al menos una imagen.");
            return;
        }

        hidePostAlert();
        submitting = true;
        submitBtn.disabled = true;

        try {
            const body = {
                type: isVideo ? "Video" : "Image",
                title,
                description: descInput.value.trim() || null,
                gameId: gameSelect.value ? Number(gameSelect.value) : null,
                isSpoiler: spoilerCheck.checked
            };

            if (isVideo) {
                if (videoSource === "file") {
                    submitBtn.textContent = "Subiendo video...";
                    const res = await API.upload("/posts/upload-video", videoFile);
                    body.videoUrl = res.url;
                } else {
                    body.videoUrl = linkUrl;
                }
            } else {
                const urls = [];
                for (let i = 0; i < selected.length; i++) {
                    submitBtn.textContent = `Subiendo ${i + 1}/${selected.length}...`;
                    const res = await API.upload("/posts/upload", selected[i].file);
                    urls.push(res.url);
                }
                body.imageUrls = urls;
            }

            submitBtn.textContent = "Publicando...";
            await API.request("/posts", { method: "POST", auth: true, body });

            submitting = false;
            closePostModal();
            showToast("Publicacion creada.");

            currentType = body.type;
            tabs.forEach(t => t.classList.toggle("active", t.dataset.type === currentType));
            loadFeed();
        } catch (err) {
            showPostAlert(err.message || "No se pudo publicar.");
        } finally {
            submitting = false;
            submitBtn.disabled = false;
            submitBtn.textContent = "Publicar";
        }
    });

    // ---------- Cargar feed ----------
    async function loadFeed() {
        renderState("⏳", "Cargando...", "Un momento por favor.");

        try {
            const posts = await API.request(`/posts/feed?type=${currentType}&pageSize=30`);

            if (!posts || posts.length === 0) {
                const labels = { Image: "imagenes", Video: "videos", Mod: "mods", Map: "mapas", Guide: "guias" };
                renderState("📭", "Nada por aqui todavia", `Se el primero en subir ${labels[currentType] || "contenido"}.`);
                return;
            }

            const list = document.createElement("div");
            list.className = "feed-list";
            posts.forEach(post => list.appendChild(buildPostCard(post)));

            container.innerHTML = "";
            container.appendChild(list);
        } catch (err) {
            renderState("⚠️", "No se pudo cargar el feed", err.message || "Intenta de nuevo en unos segundos.");
        }
    }

    // ---------- Construir una tarjeta de post ----------
    function buildPostCard(post) {
        const card = document.createElement("article");
        card.className = "ig-card";

        // --- Header ---
        const header = document.createElement("div");
        header.className = "ig-header";

        const avatar = document.createElement("div");
        avatar.className = "avatar-badge";
        avatar.textContent = post.user.username.charAt(0).toUpperCase(); // seguro

        const headerText = document.createElement("div");
        headerText.className = "ig-header-text";
        const uname = document.createElement("span");
        uname.className = "ig-username";
        uname.textContent = post.user.username; // seguro
        headerText.appendChild(uname);
        if (post.gameName) {
            const game = document.createElement("span");
            game.className = "ig-game";
            game.textContent = post.gameName; // seguro
            headerText.appendChild(game);
        }

        // Autor -> perfil (id numerico, no viene de texto libre)
        const authorLink = document.createElement("a");
        authorLink.href = `profile.html?id=${Number(post.user.id)}`;
        authorLink.style.cssText = "display:flex;align-items:center;gap:10px;text-decoration:none;color:inherit;";
        authorLink.appendChild(avatar);
        authorLink.appendChild(headerText);
        header.appendChild(authorLink);

        // Eliminar: solo visible para el autor (el backend lo vuelve a validar)
        if (Shell.canDeletePost(post, user)) {
            const delBtn = document.createElement("button");
            delBtn.className = "btn danger";
            delBtn.type = "button";
            delBtn.style.cssText = "margin-left:auto;padding:5px 10px;font-size:12px;";
            delBtn.textContent = "Eliminar";
            delBtn.addEventListener("click", async () => {
                delBtn.disabled = true;
                if (await Shell.deletePost(post)) {
                    card.remove();
                    if (!container.querySelector(".ig-card")) loadFeed();
                } else {
                    delBtn.disabled = false;
                }
            });
            header.appendChild(delBtn);
        }

        // --- Media ---
        const media = document.createElement("div");
        media.className = "ig-media";
        const firstFile = post.fileUrls && post.fileUrls[0];

        if (firstFile && post.type === "Image") {
            media.appendChild(buildGallery(post.fileUrls, post.isSpoiler));
        } else if (firstFile && post.type === "Video") {
            media.appendChild(buildVideoPlayer(firstFile, post.isSpoiler));
        } else {
            const placeholder = document.createElement("div");
            placeholder.className = "placeholder-icon";
            const icons = { Mod: "🧩", Map: "🗺️", Guide: "📄" };
            placeholder.textContent = icons[post.type] || "📦";
            media.appendChild(placeholder);
        }

        // --- Acciones (like / comentar) ---
        const actions = document.createElement("div");
        actions.className = "ig-actions";

        const likeBtn = document.createElement("button");
        likeBtn.className = "icon-btn";
        likeBtn.type = "button";
        likeBtn.title = "Me gusta";
        likeBtn.innerHTML = `<span class="heart">♡</span>`;

        const commentBtn = document.createElement("button");
        commentBtn.className = "icon-btn";
        commentBtn.type = "button";
        commentBtn.title = "Comentar";
        commentBtn.textContent = "💬";

        actions.appendChild(likeBtn);
        actions.appendChild(commentBtn);
        const spacer = document.createElement("span");
        spacer.className = "spacer";
        actions.appendChild(spacer);

        if (post.type === "Mod" || post.type === "Map") {
            const dlBtn = document.createElement("button");
            dlBtn.className = "icon-btn";
            dlBtn.title = "Descargar";
            dlBtn.textContent = "⬇";
            dlBtn.addEventListener("click", () => downloadPost(post.id, dlBtn));
            actions.appendChild(dlBtn);
        }

        // --- Cuerpo: likes, caption, tags ---
        const body = document.createElement("div");
        body.className = "ig-body";

        const likesLine = document.createElement("p");
        likesLine.className = "ig-likes";
        let likeCount = Number(post.likesCount) || 0;
        likesLine.textContent = `${likeCount} me gusta`;

        likeBtn.addEventListener("click", async () => {
            const isLiked = likeBtn.classList.contains("liked");
            try {
                if (isLiked) {
                    await API.request(`/posts/${post.id}/like`, { method: "DELETE", auth: true });
                    likeCount = Math.max(0, likeCount - 1);
                    likeBtn.classList.remove("liked");
                    likeBtn.querySelector(".heart").textContent = "♡";
                } else {
                    await API.request(`/posts/${post.id}/like`, { method: "POST", auth: true });
                    likeCount += 1;
                    likeBtn.classList.add("liked");
                    likeBtn.querySelector(".heart").textContent = "♥";
                }
                likesLine.textContent = `${likeCount} me gusta`;
            } catch (err) {
                showToast(err.message || "No se pudo procesar el like.", true);
            }
        });

        const caption = document.createElement("p");
        caption.className = "ig-caption";
        const capUser = document.createElement("span");
        capUser.className = "cap-user";
        capUser.textContent = post.user.username; // seguro
        caption.appendChild(capUser);
        const titleLink = document.createElement("a");
        titleLink.href = `post.html?id=${Number(post.id)}`;
        titleLink.style.cssText = "color:inherit;text-decoration:none;";
        titleLink.textContent = post.title; // seguro, nunca ejecuta HTML
        caption.appendChild(titleLink);

        body.appendChild(likesLine);
        body.appendChild(caption);

        if (post.description) {
            const desc = document.createElement("p");
            desc.className = "ig-caption";
            desc.style.color = "var(--text-dim)";
            desc.textContent = post.description; // seguro
            body.appendChild(desc);
        }

        if (post.tags && post.tags.length > 0) {
            const tagsWrap = document.createElement("div");
            tagsWrap.className = "ig-tags";
            post.tags.forEach(tag => {
                const pill = document.createElement("span");
                pill.className = "tag-pill";
                pill.textContent = "#" + tag; // seguro
                tagsWrap.appendChild(pill);
            });
            body.appendChild(tagsWrap);
        }

        // --- Comentarios (panel expandible) ---
        const commentsToggle = document.createElement("button");
        commentsToggle.className = "ig-comments-toggle";
        commentsToggle.type = "button";
        commentsToggle.textContent = post.commentsCount > 0
            ? `Ver los ${post.commentsCount} comentarios`
            : "Se el primero en comentar";

        const commentsPanel = document.createElement("div");
        commentsPanel.className = "ig-comments-panel";
        let commentsLoaded = false;

        async function openComments() {
            commentsPanel.classList.add("open");
            if (!commentsLoaded) {
                commentsPanel.innerHTML = `<p class="ig-comments-empty">Cargando comentarios...</p>`;
                try {
                    const comments = await API.request(`/posts/${post.id}/comments`);
                    commentsLoaded = true;
                    renderComments(commentsPanel, comments, post.id);
                } catch (err) {
                    commentsPanel.innerHTML = "";
                    const errMsg = document.createElement("p");
                    errMsg.className = "ig-comments-empty";
                    errMsg.textContent = "No se pudieron cargar los comentarios.";
                    commentsPanel.appendChild(errMsg);
                }
            }
        }

        commentsToggle.addEventListener("click", () => {
            const isOpen = commentsPanel.classList.contains("open");
            if (isOpen) {
                commentsPanel.classList.remove("open");
            } else {
                openComments();
            }
        });
        commentBtn.addEventListener("click", () => {
            openComments();
            commentsPanel.classList.add("open");
            setTimeout(() => commentsPanel.querySelector("input")?.focus(), 50);
        });

        body.appendChild(commentsToggle);
        body.appendChild(commentsPanel);

        card.appendChild(header);
        card.appendChild(media);
        card.appendChild(actions);
        card.appendChild(body);
        return card;
    }

    // ---------- Galeria de imagenes (con spoiler opcional) ----------
    function buildGallery(urls, isSpoiler) {
        const wrap = document.createElement("div");
        wrap.className = "ig-gallery";

        const track = document.createElement("div");
        track.className = "ig-gallery-track";
        urls.forEach(u => {
            const img = document.createElement("img");
            img.src = safeUrl(u);
            img.alt = "";
            img.loading = "lazy";
            track.appendChild(img);
        });
        wrap.appendChild(track);

        if (urls.length > 1) {
            const counter = document.createElement("span");
            counter.className = "ig-gallery-count";
            counter.textContent = `1/${urls.length}`;
            track.addEventListener("scroll", () => {
                const i = Math.round(track.scrollLeft / track.clientWidth);
                counter.textContent = `${i + 1}/${urls.length}`;
            });
            wrap.appendChild(counter);
        }

        if (isSpoiler === true) {
            wrap.classList.add("is-spoiler");
            const overlay = document.createElement("button");
            overlay.type = "button";
            overlay.className = "spoiler-overlay";
            overlay.innerHTML = `<span class="spoiler-title">⚠ Spoiler</span><span>Haz clic para ver</span>`; // texto fijo
            overlay.addEventListener("click", () => {
                wrap.classList.remove("is-spoiler");
                overlay.remove();
            });
            wrap.appendChild(overlay);
        }
        return wrap;
    }

    // ---------- Renderizar lista de comentarios + form para agregar ----------
    function renderComments(panelEl, comments, postId) {
        panelEl.innerHTML = "";

        if (comments.length === 0) {
            const empty = document.createElement("p");
            empty.className = "ig-comments-empty";
            empty.textContent = "Todavia no hay comentarios.";
            panelEl.appendChild(empty);
        } else {
            comments.forEach(c => {
                const line = document.createElement("p");
                line.className = "ig-comment";
                const cu = document.createElement("span");
                cu.className = "cu";
                cu.textContent = c.user.username; // seguro
                const ct = document.createElement("span");
                ct.className = "ct";
                ct.textContent = c.content; // seguro — el mas importante, texto libre del usuario
                line.appendChild(cu);
                line.appendChild(ct);
                panelEl.appendChild(line);
            });
        }

        // --- Form para agregar comentario ---
        const form = document.createElement("form");
        form.className = "ig-comment-form";

        const input = document.createElement("input");
        input.type = "text";
        input.placeholder = "Escribe un comentario...";
        input.maxLength = 500;
        input.required = true;

        const submitBtn = document.createElement("button");
        submitBtn.type = "submit";
        submitBtn.textContent = "Publicar";
        submitBtn.disabled = true;

        form.appendChild(input);
        form.appendChild(submitBtn);

        input.addEventListener("input", () => {
            submitBtn.disabled = input.value.trim().length === 0;
        });

        form.addEventListener("submit", async (e) => {
            e.preventDefault();
            const content = input.value.trim();
            if (!content) return;

            submitBtn.disabled = true;
            try {
                const newComment = await API.request(`/posts/${postId}/comments`, {
                    method: "POST",
                    auth: true,
                    body: { content }
                });

                const empty = panelEl.querySelector(".ig-comments-empty");
                if (empty) empty.remove();

                const line = document.createElement("p");
                line.className = "ig-comment";
                const cu = document.createElement("span");
                cu.className = "cu";
                cu.textContent = newComment.user.username; // seguro
                const ct = document.createElement("span");
                ct.className = "ct";
                ct.textContent = newComment.content; // seguro
                line.appendChild(cu);
                line.appendChild(ct);
                panelEl.insertBefore(line, form);

                input.value = "";
            } catch (err) {
                showToast(err.message || "No se pudo publicar el comentario.", true);
            } finally {
                submitBtn.disabled = input.value.trim().length === 0;
            }
        });

        panelEl.appendChild(form);
    }

    // ---------- Descargar (mods/mapas) ----------
    async function downloadPost(postId) {
        try {
            const result = await API.request(`/posts/${postId}/download`, { method: "POST", auth: true });
            const url = result.fileUrls && result.fileUrls[0];
            if (url) {
                window.open(safeUrl(url), "_blank");
            } else {
                showToast("Este post no tiene archivos adjuntos.", true);
            }
        } catch (err) {
            showToast(err.message || "No se pudo iniciar la descarga.", true);
        }
    }

    loadFeed();
});