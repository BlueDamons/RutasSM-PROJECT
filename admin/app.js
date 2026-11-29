"use strict";

// Public bootstrap values come from /api/config at runtime; no key is embedded.
const state = {
  config: null,
  token: null,
  datos: { places: [], aliases: [], categories: [], closures: [] },
};

const ENTIDADES = {
  places: {
    etiqueta: "Lugares",
    singular: "Lugar",
    path: "/api/admin/places",
    idKey: "id",
  },
  aliases: {
    etiqueta: "Alias",
    singular: "Alias",
    path: "/api/admin/aliases",
    idKey: "id",
  },
  categories: {
    etiqueta: "Categorías",
    singular: "Categoría",
    path: "/api/admin/categories",
    idKey: "id",
  },
  closures: {
    etiqueta: "Cierres",
    singular: "Cierre",
    path: "/api/admin/closures",
    idKey: "id",
  },
};

const CAMPOS = {
  places: [
    { name: "id", label: "Identificador", required: true, soloCrear: true },
    { name: "name", label: "Nombre", required: true },
    { name: "lat", label: "Latitud", type: "number", step: "any", required: true },
    { name: "lng", label: "Longitud", type: "number", step: "any", required: true },
    { name: "short_name", label: "Nombre corto" },
    { name: "category_id", label: "ID de categoría" },
    { name: "building", label: "Edificio" },
    { name: "floor", label: "Piso" },
    // The admin list response omits these, so they must not be sent on edit.
    { name: "description", label: "Descripción", textarea: true, soloCrear: true },
    { name: "hours", label: "Horario", soloCrear: true },
    { name: "icon", label: "Icono" },
    { name: "photo_url", label: "URL de la foto", type: "url" },
    { name: "verified", label: "Ubicación verificada", type: "checkbox" },
    { name: "active", label: "Activo", type: "checkbox", valorInicial: true },
  ],
  aliases: [
    {
      name: "place_id",
      label: "ID del lugar",
      required: true,
      soloCrear: true,
    },
    { name: "alias", label: "Alias", required: true },
    {
      name: "kind",
      label: "Tipo",
      type: "select",
      options: ["formal", "student", "old"],
      valorInicial: "student",
    },
  ],
  categories: [
    { name: "id", label: "Identificador", required: true, soloCrear: true },
    { name: "name", label: "Nombre", required: true },
    { name: "slug", label: "Slug", required: true },
    { name: "icon", label: "Icono" },
    { name: "parent_id", label: "ID de la categoría padre" },
    {
      name: "sort_order",
      label: "Orden",
      type: "number",
      step: "1",
      valorInicial: 0,
    },
  ],
  closures: [
    { name: "edge_id", label: "ID del tramo", required: true, soloCrear: true },
    { name: "reason", label: "Motivo" },
    { name: "active_since", label: "Desde", type: "datetime-local" },
    { name: "active_until", label: "Hasta", type: "datetime-local" },
  ],
};

const CONTADORES = {
  places: "num-lugares",
  aliases: "num-alias",
  categories: "num-categorias",
  closures: "num-cierres",
};

const TIPOS_ALIAS = { formal: "Formal", student: "Estudiantil", old: "Antiguo" };
let secuenciaFormularios = 0;

function crear(tag, props = {}, children = []) {
  const nodo = document.createElement(tag);
  for (const [clave, valor] of Object.entries(props)) {
    if (valor === undefined || valor === null || valor === false) continue;
    if (clave === "text") nodo.textContent = valor;
    else if (clave === "class") nodo.className = valor;
    else if (clave === "dataset") Object.assign(nodo.dataset, valor);
    else if (clave in nodo) nodo[clave] = valor;
    else nodo.setAttribute(clave, valor);
  }
  for (const hijo of [].concat(children)) {
    if (hijo !== null && hijo !== undefined) nodo.append(hijo);
  }
  return nodo;
}

function estado(mensaje, tipo = "info") {
  const area = document.getElementById("estado");
  area.textContent = mensaje;
  area.dataset.tipo = tipo;
}

function falla(mensaje) {
  const error = new Error(mensaje);
  error.mensajeUI = mensaje;
  return error;
}

function mensajeError(error) {
  if (error && error.mensajeUI) return error.mensajeUI;
  const tecnico = error instanceof Error ? error.message : String(error || "");
  if (tecnico) console.warn("Detalle técnico:", tecnico);
  const texto = tecnico.toLowerCase();
  if (
    texto.includes("failed to fetch") ||
    texto.includes("networkerror") ||
    texto.includes("load failed") ||
    texto.includes("network")
  ) {
    return "No se pudo conectar con el servidor. Revisa tu conexión e inténtalo de nuevo.";
  }
  return "Se produjo un error inesperado. Inténtalo de nuevo.";
}

function mensajeHttp(codigo, detalle) {
  const tecnico = typeof detalle === "string" ? detalle.trim() : "";
  if (tecnico) console.warn("Detalle del servidor:", tecnico);
  const texto = tecnico.toLowerCase();
  const comunes = {
    400: "La solicitud no es válida; revisa los datos introducidos",
    401: "Tu sesión no es válida o ha caducado; inicia sesión de nuevo",
    403: "No tienes permisos de administrador",
    404: "No se encontró el recurso solicitado",
    409: "El registro ya existe o entra en conflicto con otro",
    422: "Los datos introducidos no son válidos",
    500: "El servidor tuvo un error inesperado; inténtalo más tarde",
  };
  let base = comunes[codigo] || "Se produjo un error inesperado";
  if (texto.includes("admin access denied")) {
    base = "No tienes permisos de administrador";
  } else if (
    texto.includes("invalid or expired") ||
    texto.includes("invalid admin token") ||
    texto.includes("token required")
  ) {
    base = "Tu sesión no es válida o ha caducado; inicia sesión de nuevo";
  } else if (texto.includes("already exists")) {
    base = "El registro ya existe o entra en conflicto con otro";
  }
  return `${base}. Código: ${codigo}.`;
}

function mensajeProveedor(cuerpo, codigo) {
  const tecnico =
    cuerpo && (cuerpo.error_description || cuerpo.error || cuerpo.msg || cuerpo.message);
  if (tecnico) console.warn("Detalle del proveedor de acceso:", tecnico);
  const texto = String(tecnico || "").toLowerCase();
  if (
    texto.includes("invalid login credentials") ||
    texto.includes("invalid credentials") ||
    texto.includes("user not found")
  ) {
    return "Correo electrónico o contraseña incorrectos.";
  }
  if (texto.includes("email not confirmed") || texto.includes("not confirmed")) {
    return "Debes confirmar tu correo electrónico antes de entrar.";
  }
  if (texto.includes("too many requests") || texto.includes("rate limit")) {
    return "Demasiados intentos. Espera un momento y vuelve a intentarlo.";
  }
  if (codigo === 401) {
    return "Tu sesión no es válida o ha caducado; inicia sesión de nuevo. Código: 401.";
  }
  if (codigo === 403) {
    return "No tienes permisos de administrador. Código: 403.";
  }
  return `No se pudo iniciar sesión. Código: ${codigo || "desconocido"}.`;
}

function mensajeAlmacenamiento(codigo, cuerpo, bucket) {
  const tecnico = cuerpo && (cuerpo.message || cuerpo.error);
  if (tecnico) console.warn("Detalle del almacenamiento:", tecnico);
  const texto = String(tecnico || "").toLowerCase();
  const extra = " Puedes guardar una URL manualmente.";
  if (
    texto.includes("bucket") &&
    (texto.includes("not found") || texto.includes("does not exist"))
  ) {
    return `No se pudo subir la foto: el depósito "${bucket}" no existe o no es accesible. Código: ${codigo}.${extra}`;
  }
  if (codigo === 401 || texto.includes("jwt") || texto.includes("unauthorized")) {
    return `No se pudo subir la foto: tu sesión no es válida o ha caducado. Código: 401.${extra}`;
  }
  if (codigo === 403) {
    return `No se pudo subir la foto: no tienes permisos para escribir en el depósito. Código: 403.${extra}`;
  }
  return `No se pudo subir la foto. Código: ${codigo}.${extra}`;
}

async function api(ruta, opciones = {}) {
  const cabeceras = new Headers(opciones.headers || {});
  if (state.token) cabeceras.set("Authorization", `Bearer ${state.token}`);
  if (opciones.body) cabeceras.set("Content-Type", "application/json");

  const respuesta = await fetch(ruta, { ...opciones, headers: cabeceras });
  if (!respuesta.ok) {
    let detalle = "";
    try {
      const cuerpo = await respuesta.json();
      detalle =
        (typeof cuerpo.detail === "string" && cuerpo.detail) || cuerpo.message || "";
    } catch {
      // A non-JSON error body still gets a readable Spanish status message.
    }
    throw falla(mensajeHttp(respuesta.status, detalle));
  }
  return respuesta.status === 204 ? null : respuesta.json();
}

async function iniciarSesion(formulario) {
  if (!state.config || !state.config.supabase_url || !state.config.publishable_key) {
    estado("La configuración pública no está disponible. Recarga la página.", "error");
    return;
  }
  const correo = formulario.elements.namedItem("correo").value.trim();
  const clave = formulario.elements.namedItem("clave").value;
  if (!correo || !clave) {
    estado("Introduce tu correo electrónico y tu contraseña.", "error");
    return;
  }

  const base = state.config.supabase_url.replace(/\/+$/, "");
  const destino = `${base}/auth/v1/token?grant_type=password`;

  try {
    const respuesta = await fetch(destino, {
      method: "POST",
      headers: {
        apikey: state.config.publishable_key,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ email: correo, password: clave }),
    });
    const cuerpo = await respuesta.json().catch(() => ({}));
    if (!respuesta.ok || !cuerpo.access_token) {
      estado(`Acceso denegado. ${mensajeProveedor(cuerpo, respuesta.status)}`, "error");
      return;
    }

    // The access token lives in memory only and is never written to storage.
    state.token = cuerpo.access_token;
    try {
      await cargarDatos();
    } catch (error) {
      state.token = null;
      formulario.reset();
      document.getElementById("acceso").hidden = false;
      document.getElementById("panel").hidden = true;
      estado(`No se pudo cargar el panel. ${mensajeError(error)}`, "error");
      return;
    }
    document.getElementById("acceso").hidden = true;
    document.getElementById("panel").hidden = false;
    formulario.reset();
    estado("Sesión iniciada. Los datos del panel están actualizados.", "ok");
  } catch (error) {
    estado(mensajeError(error), "error");
  }
}

function cerrarSesion() {
  state.token = null;
  document.getElementById("panel").hidden = true;
  document.getElementById("acceso").hidden = false;
  estado("Sesión cerrada.", "ok");
}

async function cargarDatos() {
  const claves = Object.keys(ENTIDADES);
  const respuestas = await Promise.all(
    claves.map((clave) => api(ENTIDADES[clave].path))
  );
  claves.forEach((clave, indice) => {
    state.datos[clave] = Array.isArray(respuestas[indice]) ? respuestas[indice] : [];
  });
  for (const clave of claves) {
    const contador = document.getElementById(CONTADORES[clave]);
    if (contador) {
      contador.textContent =
        `${ENTIDADES[clave].etiqueta} (${state.datos[clave].length})`;
    }
    renderizarEntidad(clave);
  }
  renderizarFotos();
}

function horaLocal(iso) {
  if (!iso) return "";
  const fecha = new Date(iso);
  if (Number.isNaN(fecha.getTime())) return "";
  const dos = (numero) => String(numero).padStart(2, "0");
  return (
    `${fecha.getFullYear()}-${dos(fecha.getMonth() + 1)}-${dos(fecha.getDate())}` +
    `T${dos(fecha.getHours())}:${dos(fecha.getMinutes())}`
  );
}

function crearCampo(campo, fila, prefijo) {
  const id = `${prefijo}-${campo.name}`;
  const etiqueta = crear("label", { htmlFor: id, text: campo.label });
  const valorFila = fila ? fila[campo.name] : undefined;
  let input;

  if (campo.type === "select") {
    input = crear("select", { id, name: campo.name });
    for (const opcion of campo.options || []) {
      input.append(
        crear("option", { value: opcion, text: TIPOS_ALIAS[opcion] || opcion })
      );
    }
    input.value =
      valorFila !== undefined && valorFila !== null
        ? String(valorFila)
        : campo.valorInicial || "";
  } else if (campo.textarea) {
    input = crear("textarea", { id, name: campo.name, required: !!campo.required });
    if (valorFila !== undefined && valorFila !== null) input.value = valorFila;
  } else {
    const props = {
      id,
      name: campo.name,
      type: campo.type || "text",
      required: !!campo.required,
    };
    if (campo.step) props.step = campo.step;
    if (campo.type === "checkbox") {
      props.checked = valorFila !== undefined ? !!valorFila : !!campo.valorInicial;
    } else if (valorFila !== undefined && valorFila !== null) {
      props.value =
        campo.type === "datetime-local" ? horaLocal(valorFila) : String(valorFila);
    } else if (campo.valorInicial !== undefined && campo.type !== "datetime-local") {
      props.value = String(campo.valorInicial);
    }
    input = crear("input", props);
  }

  return crear("div", {}, [etiqueta, input]);
}

function crearFormulario(clave, fila, esEdicion) {
  const prefijo = `form-${++secuenciaFormularios}`;
  const entidad = ENTIDADES[clave];
  const formData = {
    class: esEdicion ? "edit-form" : "create-form",
    dataset: { clave },
  };
  if (esEdicion) formData.dataset.id = String(fila[entidad.idKey]);
  if (esEdicion) formData.hidden = true;
  const formulario = crear("form", formData);
  const grupo = crear("fieldset");
  grupo.append(
    crear("legend", {
      text: esEdicion
        ? `Editar ${entidad.singular.toLowerCase()}: ${fila[entidad.idKey]}`
        : `Nuevo ${entidad.singular.toLowerCase()}`,
    })
  );

  const rejilla = crear("div", { class: "field-grid" });
  for (const campo of CAMPOS[clave]) {
    if (esEdicion && campo.soloCrear) continue;
    rejilla.append(crearCampo(campo, fila, prefijo));
  }
  grupo.append(rejilla);

  const acciones = crear("div", { class: "actions" });
  acciones.append(
    crear("button", {
      type: "submit",
      text: esEdicion ? "Guardar cambios" : "Crear registro",
    })
  );
  if (esEdicion) {
    acciones.append(
      crear("button", {
        type: "button",
        class: "secondary",
        text: "Cancelar",
        dataset: { accion: "cancelar" },
      })
    );
  }
  grupo.append(acciones);
  formulario.append(grupo);
  return formulario;
}

function descripcionFila(clave, fila) {
  if (clave === "places") {
    return `${fila.name}${fila.category_name ? ` · ${fila.category_name}` : ""}`;
  }
  if (clave === "aliases") {
    return `${fila.alias} (${fila.kind}) → ${fila.place_id}`;
  }
  if (clave === "categories") {
    return `${fila.name} (${fila.slug})`;
  }
  return `${fila.edge_id} · ${fila.reason || "Sin motivo"}`;
}

function resumenFila(clave, fila) {
  const botones = crear("div", { class: "actions" });
  botones.append(
    crear("button", {
      type: "button",
      class: "secondary",
      text: "Editar",
      dataset: { accion: "editar" },
    }),
    crear("button", {
      type: "button",
      class: "danger",
      text: "Eliminar",
      dataset: { accion: "eliminar" },
    })
  );
  return crear("div", { class: "row-summary" }, [
    crear("div", {}, [
      crear("code", { text: String(fila[ENTIDADES[clave].idKey]) }),
      crear("span", { text: ` ${descripcionFila(clave, fila)}` }),
    ]),
    botones,
  ]);
}

function renderizarEntidad(clave) {
  const raiz = document.querySelector(`[data-entidad="${clave}"]`);
  if (!raiz) return;
  const filas = state.datos[clave];
  const nodos = [crearFormulario(clave, null, false)];
  if (filas.length === 0) {
    nodos.push(crear("p", { class: "empty", text: "No hay registros." }));
  } else {
    for (const fila of filas) {
      nodos.push(
        crear("div", { class: "row" }, [
          resumenFila(clave, fila),
          crearFormulario(clave, fila, true),
        ])
      );
    }
  }
  raiz.replaceChildren(...nodos);
}

function recogerDatos(formulario, campos, esEdicion) {
  const datos = {};
  for (const campo of campos) {
    const input = formulario.elements.namedItem(campo.name);
    if (!input) continue;
    if (input.type === "checkbox") {
      datos[campo.name] = input.checked;
      continue;
    }
    const texto = input.value.trim();
    if (texto === "") {
      // Null clears optional fields on edit; active_since rejects explicit null.
      if (esEdicion && !campo.required && campo.name !== "active_since") {
        datos[campo.name] = null;
      }
      continue;
    }
    if (campo.type === "number") datos[campo.name] = Number(texto);
    else if (campo.type === "datetime-local") {
      datos[campo.name] = new Date(texto).toISOString();
    } else datos[campo.name] = texto;
  }
  return datos;
}

async function guardar(clave, formulario) {
  const entidad = ENTIDADES[clave];
  const esEdicion = formulario.classList.contains("edit-form");
  const datos = recogerDatos(formulario, CAMPOS[clave], esEdicion);
  try {
    let ruta;
    let cuerpo = datos;
    if (esEdicion) {
      ruta = `${entidad.path}/${encodeURIComponent(formulario.dataset.id)}`;
    } else if (clave === "aliases") {
      const { place_id, ...alias } = datos;
      ruta = `/api/admin/places/${encodeURIComponent(place_id)}/aliases`;
      cuerpo = alias;
    } else {
      ruta = entidad.path;
    }
    await api(ruta, {
      method: esEdicion ? "PATCH" : "POST",
      body: JSON.stringify(cuerpo),
    });
    estado(
      `${entidad.singular} ${esEdicion ? "actualizado" : "creado"} correctamente.`,
      "ok"
    );
    await cargarDatos();
  } catch (error) {
    estado(mensajeError(error), "error");
  }
}

async function eliminar(clave, id) {
  const entidad = ENTIDADES[clave];
  if (!window.confirm(`¿Eliminar ${entidad.singular.toLowerCase()} ${id}?`)) return;
  try {
    await api(`${entidad.path}/${encodeURIComponent(id)}`, { method: "DELETE" });
    estado(`${entidad.singular} eliminado correctamente.`, "ok");
    await cargarDatos();
  } catch (error) {
    estado(mensajeError(error), "error");
  }
}

function selectorLugares(id) {
  const selector = crear("select", { id, name: "lugar" });
  if (state.datos.places.length === 0) {
    selector.append(crear("option", { value: "", text: "No hay lugares disponibles" }));
  } else {
    for (const lugar of state.datos.places) {
      selector.append(
        crear("option", { value: lugar.id, text: `${lugar.name} (${lugar.id})` })
      );
    }
  }
  return selector;
}

function renderizarFotos() {
  const raiz = document.querySelector('[data-entidad="photos"]');
  if (!raiz) return;

  const subida = crear("form", { dataset: { accion: "subir" } });
  subida.append(
    crear("fieldset", {}, [
      crear("legend", { text: "Subir una foto al depósito" }),
      crear("label", { htmlFor: "foto-lugar", text: "Lugar" }),
      selectorLugares("foto-lugar"),
      crear("label", { htmlFor: "foto-archivo", text: "Archivo de imagen" }),
      crear("input", {
        id: "foto-archivo",
        name: "foto",
        type: "file",
        accept: "image/*",
        required: true,
      }),
      crear("div", { class: "actions" }, [
        crear("button", { type: "submit", text: "Subir y guardar" }),
      ]),
    ])
  );

  const manual = crear("form", { dataset: { accion: "manual" } });
  manual.append(
    crear("fieldset", {}, [
      crear("legend", { text: "Guardar una URL de foto manualmente" }),
      crear("label", { htmlFor: "url-lugar", text: "Lugar" }),
      selectorLugares("url-lugar"),
      crear("label", { htmlFor: "url-foto", text: "URL de la foto" }),
      crear("input", { id: "url-foto", name: "url", type: "url", required: true }),
      crear("div", { class: "actions" }, [
        crear("button", { type: "submit", class: "secondary", text: "Guardar URL" }),
      ]),
    ])
  );

  raiz.replaceChildren(subida, manual);
}

async function guardarUrl(placeId, url) {
  await api(`/api/admin/places/${encodeURIComponent(placeId)}`, {
    method: "PATCH",
    body: JSON.stringify({ photo_url: url }),
  });
  await cargarDatos();
}

async function subirFoto(formulario) {
  const base = state.config.supabase_url.replace(/\/+$/, "");
  const bucket = state.config.storage_bucket;
  const placeId = formulario.elements.namedItem("lugar").value;
  const archivo = formulario.elements.namedItem("foto").files[0];
  if (!placeId || !archivo) {
    throw falla("Selecciona un lugar y una imagen antes de subir.");
  }

  const nombre =
    `${Date.now()}-${archivo.name.replace(/[^A-Za-z0-9._-]/g, "_")}`;
  const respuesta = await fetch(
    `${base}/storage/v1/object/${encodeURIComponent(bucket)}/${encodeURIComponent(nombre)}`,
    {
      method: "POST",
      headers: {
        apikey: state.config.publishable_key,
        Authorization: `Bearer ${state.token}`,
        "Content-Type": archivo.type || "application/octet-stream",
        "x-upsert": "true",
      },
      body: archivo,
    }
  );
  if (!respuesta.ok) {
    const detalle = await respuesta.json().catch(() => ({}));
    throw falla(mensajeAlmacenamiento(respuesta.status, detalle, bucket));
  }
  const subida = await respuesta.json().catch(() => ({}));
  // Supabase's Key already starts with the bucket; use the client-known
  // sanitised filename so the bucket never appears twice in the public URL.
  const publica =
    subida.publicUrl ||
    `${base}/storage/v1/object/public/${encodeURIComponent(bucket)}/${encodeURIComponent(nombre)}`;
  await guardarUrl(placeId, publica);
  estado("Foto subida y asociada al lugar.", "ok");
}

function inicializarEventos() {
  const acceso = document.getElementById("formulario-acceso");
  acceso.addEventListener("submit", (evento) => {
    evento.preventDefault();
    void iniciarSesion(acceso);
  });
  document.getElementById("cerrar-sesion").addEventListener("click", cerrarSesion);
  document.getElementById("recargar").addEventListener("click", () => {
    void cargarDatos()
      .then(() => estado("Datos actualizados.", "ok"))
      .catch((error) => estado(mensajeError(error), "error"));
  });

  for (const clave of Object.keys(ENTIDADES)) {
    const raiz = document.querySelector(`[data-entidad="${clave}"]`);
    raiz.addEventListener("submit", (evento) => {
      const formulario = evento.target.closest("form");
      if (!formulario || formulario.dataset.clave !== clave) return;
      evento.preventDefault();
      void guardar(clave, formulario);
    });
    raiz.addEventListener("click", (evento) => {
      const boton = evento.target.closest("button[data-accion]");
      if (!boton || !raiz.contains(boton)) return;
      const fila = boton.closest(".row");
      if (!fila) return;
      const id = fila.dataset.id || "";
      if (boton.dataset.accion === "editar") {
        const formulario = fila.querySelector(".edit-form");
        formulario.hidden = !formulario.hidden;
      } else if (boton.dataset.accion === "cancelar") {
        fila.querySelector(".edit-form").hidden = true;
      } else if (boton.dataset.accion === "eliminar") {
        void eliminar(clave, id);
      }
    });
  }

  const fotos = document.querySelector('[data-entidad="photos"]');
  fotos.addEventListener("submit", (evento) => {
    const formulario = evento.target.closest("form");
    if (!formulario || !fotos.contains(formulario)) return;
    evento.preventDefault();
    void (async () => {
      try {
        if (formulario.dataset.accion === "subir") await subirFoto(formulario);
        else if (formulario.dataset.accion === "manual") {
          const lugar = formulario.elements.namedItem("lugar").value;
          const url = formulario.elements.namedItem("url").value.trim();
          if (!lugar) throw falla("Selecciona un lugar.");
          await guardarUrl(lugar, url);
          estado("URL de foto guardada.", "ok");
        }
      } catch (error) {
        estado(mensajeError(error), "error");
      }
    })();
  });
}

async function iniciar() {
  inicializarEventos();
  try {
    const config = await api("/api/config");
    if (!config.supabase_url || !config.publishable_key || !config.storage_bucket) {
      throw falla("Faltan valores públicos de configuración.");
    }
    state.config = config;
    estado("Configuración cargada. Introduce tus credenciales.", "ok");
  } catch (error) {
    estado(`No se pudo cargar la configuración. ${mensajeError(error)}`, "error");
  }
}

void iniciar();
