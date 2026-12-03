var formActivo = "";
document.addEventListener("DOMContentLoaded", e => {
    mnxAcademica.addEventListener("click", event => {
        event.preventDefault();
        const form = event.target.closest("[data-form]")?.dataset.form;
        if (!form) return;
        formActivo = form;
        abrirVentana(form);
    });
});

//Funciones que vuelven a cargar los datos de una ventana cuando se vuelve a mostrar
const refrescarVentana = {
    busqueda_alumno: () => typeof listarAlumnos === 'function' && listarAlumnos(valorBuscar('txtBuscarAlumno')),
    busqueda_materia: () => typeof listarMaterias === 'function' && listarMaterias(valorBuscar('txtBuscarMateria')),
    busqueda_docente: () => typeof listarDocentes === 'function' && listarDocentes(valorBuscar('txtBuscarDocente')),
    busqueda_periodo: () => typeof listarPeriodos === 'function' && listarPeriodos(valorBuscar('txtBuscarPeriodo')),
    busqueda_matricula: () => typeof listarMatriculas === 'function' && listarMatriculas(valorBuscar('txtBuscarMatricula')),
    matricula: () => {
        if (typeof mostrarAlumnosMatricula === 'function') mostrarAlumnosMatricula();
        if (typeof mostrarPeriodosMatricula === 'function') mostrarPeriodosMatricula();
    }
};
function valorBuscar(id) {
    return document.getElementById(id)?.value || '';
}

function abrirVentana(form) {
    let $ventana = $(`#${form}`); //#alumno, #materia, #docente, etc.
    if ($ventana.find("form").length > 0) {
        $ventana.show();
        refrescarVentana[form]?.();
    } else {
        let url = `/views/${form}.html`;
        fetch(url).then(resp => resp.text()).then(vista => {
            $ventana.html(vista).draggable();
            cerrarVentana($ventana);
        });
    }
}
function cerrarVentana($ventana) {
    $ventana.find('.btn-close').on('click', e => {
        $(`#${e.currentTarget.dataset.form}`).hide();
    });
}

//Evita que el texto de la base de datos rompa el HTML (comillas, <, >, &)
function esc(texto) {
    return String(texto ?? '').replace(/[&<>"']/g, c => ({
        '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
    }[c]));
}
//Convierte un objeto a JSON seguro para usarlo dentro de un atributo onClick
function attr(objeto) {
    return esc(JSON.stringify(objeto));
}
function mensajeError(texto) {
    if (window.alertify) alertify.error(texto); else alert(texto);
}

async function obtenerDatos(buscar = '', form = 'Alumnos') {
    const respuesta = await fetch(`/api/${form}/buscar?buscar=${encodeURIComponent(buscar)}`, {
        method: "GET",
        headers: { "Content-Type": "application/json" }
    });
    if (!respuesta.ok) {
        mensajeError(`No se pudieron obtener los datos de ${form} (${respuesta.status})`);
        return [];
    }
    return await respuesta.json();
}

//Guarda (POST) o modifica (PUT) un registro. Devuelve true si se almaceno correctamente.
async function guardarDatos(recurso, id, datos, accion) {
    const nuevo = accion !== 'modificar',
        url = nuevo ? `/api/${recurso}` : `/api/${recurso}/${id}`,
        respuesta = await fetch(url, {
            method: nuevo ? 'POST' : 'PUT',
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify(datos)
        });
    if (!respuesta.ok) {
        let detalle = '';
        try {
            const error = await respuesta.json();
            detalle = error.title || '';
            if (error.errors) detalle += ' ' + Object.values(error.errors).flat().join(' ');
        } catch { }
        mensajeError(`No se pudo guardar (${respuesta.status}). ${detalle}`);
        return false;
    }
    return true;
}

//Elimina un registro. Devuelve true si se elimino correctamente.
async function eliminarDatos(recurso, id) {
    const respuesta = await fetch(`/api/${recurso}/${id}`, {
        method: 'DELETE',
        headers: { "Content-Type": "application/json" }
    });
    if (!respuesta.ok) {
        mensajeError(`No se pudo eliminar (${respuesta.status}) ${await respuesta.text()}`);
        return false;
    }
    return true;
}
