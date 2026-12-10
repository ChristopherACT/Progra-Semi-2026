// =====================================================
// groups.js — pantalla "Grupos"
// APIs: GET /groups, POST /groups, POST /groups/{id}/join,
//       DELETE /groups/{id}/leave
// =====================================================

document.addEventListener("DOMContentLoaded", async () => {
    const me = Shell.requireLogin();
    if (!me) return;
    Shell.setupNavbar(me);

    const { el, showToast } = Shell;
    const listEl = document.getElementById("group-list");
    const filtersEl = document.getElementById("group-filters");
    const countEl = document.getElementById("group-count");
    const searchInput = document.getElementById("group-search");
    const sortSelect = document.getElementById("group-sort");

    let groups = [];
    let currentFilter = "Todos";
    let searchText = "";
    let sortBy = "recent";
    const busy = new Set(); // grupos con una peticion join/leave en curso

    // ---------- Filtros (se aplican en el cliente) ----------
    const FILTERS = ["Todos", "Mis grupos", "Publicos", "Privados"];

    function matchesFilter(g) {
        switch (currentFilter) {
            case "Mis grupos": return g.isMember;
            case "Publicos": return g.privacy === "Public";
            case "Privados": return g.privacy === "Private";
            default: return true;
        }
    }

    function matchesSearch(g) {
        if (!searchText) return true;
        const q = searchText.toLowerCase();
        return g.name.toLowerCase().includes(q)
            || (g.description || "").toLowerCase().includes(q)
            || (g.createdBy && g.createdBy.username.toLowerCase().includes(q));
    }

    function renderFilters() {
        filtersEl.innerHTML = "";
        FILTERS.forEach(name => {
            const chip = el("button", "chip" + (name === currentFilter ? " active" : ""), name);
            chip.type = "button";
            chip.addEventListener("click", () => {
                currentFilter = name;
                renderFilters();
                renderList();
            });
            filtersEl.appendChild(chip);
        });
    }

    function sorted(items) {
        const copy = items.slice();
        if (sortBy === "members") copy.sort((a, b) => b.membersCount - a.membersCount || b.id - a.id);
        else if (sortBy === "name") copy.sort((a, b) => a.name.localeCompare(b.name, "es", { sensitivity: "base" }));
        else copy.sort((a, b) => b.id - a.id);
        return copy;
    }

    // ---------- Lista ----------
    function membersLabel(n) {
        return `${n.toLocaleString("es")} ${n === 1 ? "miembro" : "miembros"}`;
    }

    function updateJoinButton(btn, g) {
        btn.className = "btn" + (g.isMember ? " joined" : " primary");
        btn.textContent = g.isMember ? "Unido" : "Unirme";
        btn.title = g.isMember ? "Clic para salir del grupo" : "";
        btn.disabled = busy.has(g.id);
    }

    async function toggleMembership(g, btn, members) {
        if (busy.has(g.id)) return;
        busy.add(g.id);
        btn.disabled = true;
        const wasMember = g.isMember;
        try {
            if (wasMember) {
                await API.request(`/groups/${g.id}/leave`, { method: "DELETE", auth: true });
                g.isMember = false;
                g.membersCount = Math.max(0, g.membersCount - 1);
                showToast(`Saliste de "${g.name}".`);
            } else {
                await API.request(`/groups/${g.id}/join`, { method: "POST", auth: true });
                g.isMember = true;
                g.membersCount += 1;
                showToast(`Te uniste a "${g.name}".`);
            }
        } catch (err) {
            if (err.status === 409) {
                // Ya era miembro: solo se sincroniza el estado
                g.isMember = true;
                showToast("Ya eres miembro de este grupo.");
            } else if (err.status === 404 && wasMember) {
                // Ya no era miembro: se sincroniza el estado
                g.isMember = false;
                showToast("Ya no eres miembro de este grupo.");
            } else if (err.status === 404) {
                groups = groups.filter(x => x.id !== g.id);
                showToast("Ese grupo ya no existe.", true);
            } else if (err.status === 401) {
                showToast("Tu sesion expiro. Inicia sesion de nuevo.", true);
                setTimeout(() => { window.location.href = "index.html"; }, 1200);
            } else {
                showToast(err.message || "No se pudo completar la accion.", true);
            }
        } finally {
            busy.delete(g.id);
        }
        // Re-render: actualiza contador, boton y respeta el filtro "Mis grupos"
        renderList();
    }

    function buildRow(g) {
        const row = el("div", "server-row");
        row.appendChild(el("div", "group-avatar", (g.name.charAt(0) || "?").toUpperCase()));

        const main = el("div", "server-main");
        const name = el("div", "server-name");
        name.appendChild(el("span", "s-title", g.name));
        name.appendChild(el("span", "pill", g.privacy === "Private" ? "Privado" : "Publico"));
        if (g.createdBy && g.createdBy.id === me.id) name.appendChild(el("span", "pill accent", "Tuyo"));
        main.appendChild(name);
        if (g.description) main.appendChild(el("div", "group-desc", g.description));
        if (g.createdBy) main.appendChild(el("div", "group-by", `Creado por ${g.createdBy.username}`));
        row.appendChild(main);

        const meta = el("div", "server-meta");
        meta.appendChild(el("b", null, membersLabel(g.membersCount)));
        const btn = el("button", "btn");
        btn.type = "button";
        updateJoinButton(btn, g);
        btn.addEventListener("click", () => toggleMembership(g, btn));
        meta.appendChild(btn);
        if (Shell.canDeleteOwned(g.createdBy && g.createdBy.id, me)) {
            const del = el("button", "btn danger", "Eliminar");
            del.type = "button";
            del.addEventListener("click", async () => {
                del.disabled = true;
                if (await Shell.deleteOwned("group", { id: g.id, name: g.name })) {
                    groups = groups.filter(x => x.id !== g.id);
                    renderList();
                } else {
                    del.disabled = false;
                }
            });
            meta.appendChild(del);
        }
        row.appendChild(meta);
        return row;
    }

    function renderList() {
        const visible = sorted(groups.filter(g => matchesFilter(g) && matchesSearch(g)));
        listEl.innerHTML = "";

        const filtered = currentFilter !== "Todos" || searchText;
        countEl.textContent = groups.length === 0 ? ""
            : filtered ? `${visible.length} de ${groups.length} grupos`
            : `${groups.length} ${groups.length === 1 ? "grupo" : "grupos"}`;

        if (visible.length === 0) {
            if (groups.length === 0) Shell.showState(listEl, "Sin grupos", "Todavia no hay grupos. ¡Crea el primero!");
            else if (currentFilter === "Mis grupos" && !searchText) Shell.showState(listEl, "Aun no te has unido a ningun grupo", "Explora la lista completa y unete a uno.");
            else Shell.showState(listEl, "Sin resultados", "Prueba con otra busqueda o cambia el filtro.");
            return;
        }
        visible.forEach(g => listEl.appendChild(buildRow(g)));
    }

    async function load() {
        Shell.showState(listEl, "Cargando...", "Un momento por favor.");
        try {
            // auth: true envia el token para que la API marque en cuales grupos eres miembro
            groups = await API.request("/groups", { auth: true });
            renderFilters();
            renderList();
        } catch (err) {
            renderFilters();
            countEl.textContent = "";
            Shell.showState(listEl, "No se pudieron cargar los grupos", err.message || "Intenta de nuevo.");
        }
    }

    // ---------- Buscador / orden ----------
    let searchTimer;
    searchInput.addEventListener("input", () => {
        clearTimeout(searchTimer);
        searchTimer = setTimeout(() => {
            const value = searchInput.value.trim();
            if (value === searchText) return;
            searchText = value;
            renderList();
        }, 200);
    });
    sortSelect.addEventListener("change", () => {
        sortBy = sortSelect.value;
        renderList();
    });

    // ---------- Modal: crear grupo ----------
    const modal = document.getElementById("group-modal");
    const form = document.getElementById("group-form");
    const alertEl = document.getElementById("group-alert");
    const submit = document.getElementById("group-submit");

    function openModal() {
        alertEl.className = "alert";
        alertEl.textContent = "";
        modal.classList.add("open");
        document.getElementById("grp-name").focus();
    }
    function closeModal() {
        modal.classList.remove("open");
        form.reset();
    }

    document.getElementById("add-group-btn").addEventListener("click", openModal);
    document.getElementById("group-cancel").addEventListener("click", closeModal);
    modal.addEventListener("click", (e) => { if (e.target === modal) closeModal(); });
    document.addEventListener("keydown", (e) => {
        if (e.key === "Escape" && modal.classList.contains("open")) closeModal();
    });

    function showError(message) {
        alertEl.textContent = message; // textContent: seguro
        alertEl.className = "alert error";
    }

    form.addEventListener("submit", async (e) => {
        e.preventDefault();
        const name = document.getElementById("grp-name").value.trim();
        const description = document.getElementById("grp-desc").value.trim();
        const privacy = document.getElementById("grp-privacy").value;

        // Validaciones de UX (el backend las repite)
        if (!name) return showError("Escribe el nombre del grupo.");
        if (name.length > 100) return showError("El nombre no puede pasar de 100 caracteres.");
        if (description.length > 500) return showError("La descripcion no puede pasar de 500 caracteres.");
        if (groups.some(g => g.name.toLowerCase() === name.toLowerCase())) {
            return showError("Ya existe un grupo con ese nombre.");
        }

        submit.disabled = true;
        try {
            const created = await API.request("/groups", {
                method: "POST",
                auth: true,
                body: { name, description: description || null, privacy }
            });
            groups.push(created);
            // Asegura que el grupo nuevo se vea en la lista
            currentFilter = "Todos";
            searchText = "";
            searchInput.value = "";
            closeModal();
            renderFilters();
            renderList();
            showToast("Grupo creado.");
        } catch (err) {
            showError(err.message || "No se pudo crear el grupo.");
        } finally {
            submit.disabled = false;
        }
    });

    load();
});
