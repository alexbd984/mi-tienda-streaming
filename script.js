/* ============================================================
   STREAMING · Lógica de la tienda principal
   - Catálogo y combos dinámicos (/api/products, /api/combos)
   - Carrito persistente (localStorage) con cantidades
   - Checkout con comprobante y seguimiento del pedido
   ============================================================ */

const state = {
    productos: [],
    combos: [],
    carrito: [],
    cuentasPago: {},
    categoriaActiva: "",
    busqueda: "",
    vistaCombos: false,
    pedidoActual: null,
    seguimientoTimer: null,
    comprobantePreviewUrl: null,
    heroImages: []
};

const distributorStorePathId = window.location.pathname.match(/^\/tienda\/([A-Za-z0-9_-]+)\/?$/)?.[1] || null;
const isDistributorStorePage = ["/cliente-distribuidor.html", "/cliente-distribuidor"].includes(window.location.pathname);
const distributorStoreQueryId = isDistributorStorePage
    ? new URLSearchParams(window.location.search).get("id")
    : null;
const distributorStoreId = distributorStorePathId ||
    (distributorStoreQueryId && /^[A-Za-z0-9_-]+$/.test(distributorStoreQueryId) ? distributorStoreQueryId : null);
const orderResponsible = distributorStoreId ? "distribuidor" : "administrador";
const CART_KEY = distributorStoreId ? `tienda-carrito-${distributorStoreId}` : "tienda-carrito";
const fmtCOP = new Intl.NumberFormat("es-CO", {
    style: "currency",
    currency: "COP",
    maximumFractionDigits: 0
});

function $(id) { return document.getElementById(id); }
function formatCOP(value) { return fmtCOP.format(Number(value) || 0); }
function normalizeText(value) {
    return String(value || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
}

/* ---------- Avisos flotantes ---------- */
function toast(message, type = "ok") {
    const region = $("toast-region");
    if (!region) return;
    const node = document.createElement("div");
    node.className = `toast${type === "error" ? " is-error" : ""}`;
    node.setAttribute("role", type === "error" ? "alert" : "status");
    const dot = document.createElement("span");
    dot.className = "toast-dot";
    const text = document.createElement("span");
    text.textContent = message;
    node.append(dot, text);
    region.append(node);
    setTimeout(() => {
        node.classList.add("is-leaving");
        setTimeout(() => node.remove(), 280);
    }, 3200);
}

/* ---------- Carrito persistente ---------- */
function cargarCarrito() {
    try {
        const raw = JSON.parse(localStorage.getItem(CART_KEY));
        if (!Array.isArray(raw)) return;
        state.carrito = raw
            .filter(item => item && item.id !== undefined && Number(item.cantidad) > 0)
            .map(item => ({
                ...item,
                cantidad: Math.min(99, Math.max(1, Math.trunc(Number(item.cantidad)) || 1)),
                tipo: item.tipo === "combo" ? "combo" : undefined
            }));
    } catch {
        state.carrito = [];
    }
}

function guardarCarrito() {
    try {
        localStorage.setItem(CART_KEY, JSON.stringify(state.carrito));
    } catch {
        // Almacenamiento no disponible: el carrito sigue en memoria.
    }
}

function claveItem(item) { return `${item.tipo === "combo" ? "combo" : "producto"}:${item.id}`; }

function buscarEnCatalogo(item) {
    const lista = item.tipo === "combo" ? state.combos : state.productos;
    return lista.find(entry => String(entry.id) === String(item.id)) || null;
}

function itemActualizado(item) {
    const catalogo = buscarEnCatalogo(item);
    if (!catalogo) return { ...item };
    return {
        ...item,
        nombre: catalogo.nombre,
        precio: Number(catalogo.precio) || 0,
        imagen: catalogo.imagen || item.imagen || "",
        agotado: Boolean(catalogo.agotado)
    };
}

function totalCarrito() {
    return state.carrito.reduce((sum, item) => sum + (Number(item.precio) || 0) * item.cantidad, 0);
}

function unidadesCarrito() {
    return state.carrito.reduce((sum, item) => sum + item.cantidad, 0);
}

function agregarAlCarrito(tipo, id) {
    const fuente = tipo === "combo" ? state.combos : state.productos;
    const producto = fuente.find(entry => String(entry.id) === String(id));
    if (!producto) return;
    if (producto.agotado) {
        toast(`«${producto.nombre}» está agotado en este momento.`, "error");
        return;
    }
    const existente = state.carrito.find(item => claveItem(item) === claveItem({ tipo, id: producto.id }));
    if (existente) {
        existente.cantidad = Math.min(99, existente.cantidad + 1);
        existente.precio = Number(producto.precio) || existente.precio;
        existente.agotado = false;
    } else {
        state.carrito.push({
            id: producto.id,
            tipo: tipo === "combo" ? "combo" : undefined,
            nombre: producto.nombre,
            precio: Number(producto.precio) || 0,
            imagen: producto.imagen || "",
            cantidad: 1,
            agotado: false
        });
    }
    guardarCarrito();
    renderCarrito();
    toast(`«${producto.nombre}» agregado al carrito`);
    bumpContador();
}

function cambiarCantidad(tipo, id, delta) {
    const item = state.carrito.find(entry => claveItem(entry) === claveItem({ tipo, id }));
    if (!item) return;
    const nueva = Math.min(99, Math.max(0, item.cantidad + delta));
    if (nueva === 0) {
        eliminarDelCarrito(tipo, id);
        return;
    }
    item.cantidad = nueva;
    guardarCarrito();
    renderCarrito();
}

function eliminarDelCarrito(tipo, id) {
    state.carrito = state.carrito.filter(entry => claveItem(entry) !== claveItem({ tipo, id }));
    guardarCarrito();
    renderCarrito();
}

function bumpContador() {
    const contador = $("contador-carrito");
    if (!contador) return;
    contador.classList.remove("is-bumping");
    void contador.offsetWidth;
    contador.classList.add("is-bumping");
}

/* ---------- Render del carrito ---------- */
function renderCarrito() {
    const lista = $("lista-carrito");
    const empty = $("cart-empty-message");
    const summary = $("cart-summary");
    const acciones = document.querySelector(".cart-actions");
    if (!lista) return;

    state.carrito = state.carrito.map(itemActualizado);
    guardarCarrito();

    const vacio = state.carrito.length === 0;
    if (empty) empty.hidden = !vacio;
    if (summary) summary.hidden = vacio;
    if (acciones) acciones.hidden = vacio;

    lista.replaceChildren(...state.carrito.map(item => {
        const esCombo = item.tipo === "combo";
        const fila = document.createElement("article");
        fila.className = `cart-item${item.agotado ? " agotado" : ""}`;

        const thumb = document.createElement("img");
        thumb.className = "cart-item-thumb";
        thumb.alt = "";
        thumb.loading = "lazy";
        thumb.src = item.imagen || "data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg'/%3E";
        thumb.addEventListener("error", () => { thumb.style.visibility = "hidden"; }, { once: true });

        const info = document.createElement("div");
        info.className = "cart-item-info";
        if (esCombo) {
            const tag = document.createElement("span");
            tag.className = "cart-item-tag";
            tag.textContent = "Combo";
            info.append(tag);
        }
        const nombre = document.createElement("span");
        nombre.className = "cart-item-nombre";
        nombre.textContent = `${item.nombre}${item.agotado ? " (agotado)" : ""}`;
        const unidad = document.createElement("span");
        unidad.className = "cart-item-unit";
        unidad.textContent = `${formatCOP(item.precio)} c/u`;
        info.append(nombre, unidad);

        const accionesItem = document.createElement("div");
        accionesItem.className = "cart-item-actions";
        const subtotal = document.createElement("span");
        subtotal.className = "cart-item-subtotal";
        subtotal.textContent = formatCOP(item.precio * item.cantidad);

        const qty = document.createElement("div");
        qty.className = "qty-control";
        const menos = document.createElement("button");
        menos.type = "button";
        menos.className = "qty-btn";
        menos.setAttribute("aria-label", `Quitar una unidad de ${item.nombre}`);
        menos.textContent = "−";
        menos.addEventListener("click", () => cambiarCantidad(item.tipo, item.id, -1));
        const valor = document.createElement("span");
        valor.className = "qty-value";
        valor.textContent = String(item.cantidad);
        const mas = document.createElement("button");
        mas.type = "button";
        mas.className = "qty-btn";
        mas.setAttribute("aria-label", `Agregar una unidad de ${item.nombre}`);
        mas.textContent = "+";
        mas.disabled = item.cantidad >= 99;
        mas.addEventListener("click", () => cambiarCantidad(item.tipo, item.id, 1));
        qty.append(menos, valor, mas);

        const quitar = document.createElement("button");
        quitar.type = "button";
        quitar.className = "cart-remove";
        quitar.textContent = "Eliminar";
        quitar.addEventListener("click", () => eliminarDelCarrito(item.tipo, item.id));

        accionesItem.append(subtotal, qty, quitar);
        fila.append(thumb, info, accionesItem);
        return fila;
    }));

    const total = totalCarrito();
    const subtotalEl = $("subtotal-compra");
    const totalEl = $("total-compra");
    if (subtotalEl) subtotalEl.textContent = formatCOP(total);
    if (totalEl) totalEl.textContent = formatCOP(total);
    const contador = $("contador-carrito");
    if (contador) contador.textContent = String(unidadesCarrito());
}

/* ---------- Catálogo ---------- */
function productoCoincide(producto, termino) {
    if (!termino) return true;
    return normalizeText(`${producto.nombre} ${producto.descripcion || ""} ${producto.categoria || ""}`).includes(termino);
}

function combosCoincide(combo, termino) {
    if (!termino) return true;
    return normalizeText(`${combo.nombre} ${combo.descripcion || ""} ${(combo.servicios || []).join(" ")}`).includes(termino);
}

function crearEstadoVacio(titulo, detalle) {
    const div = document.createElement("div");
    div.className = "empty-state";
    const strong = document.createElement("strong");
    strong.textContent = titulo;
    const p = document.createElement("p");
    p.textContent = detalle;
    div.append(strong, p);
    return div;
}

const FALLBACK_IMAGE = "data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 320 200'%3E%3Cdefs%3E%3ClinearGradient id='g' x1='0' y1='0' x2='1' y2='1'%3E%3Cstop offset='0' stop-color='%237900FF'/%3E%3Cstop offset='1' stop-color='%23087CFF'/%3E%3C/linearGradient%3E%3C/defs%3E%3Crect width='320' height='200' fill='url(%23g)'/%3E%3Ctext x='160' y='108' font-family='Arial' font-size='18' font-weight='700' fill='white' text-anchor='middle'%3ESTREAMING%3C/text%3E%3C/svg%3E";

function crearTarjeta(item, esCombo) {
    const agotado = Boolean(item.agotado);
    const card = document.createElement("article");
    card.className = `producto${esCombo ? " combo" : ""}${agotado ? " agotado" : ""}${esCombo && item.destacado ? " destacado" : ""}`;

    const media = document.createElement("div");
    media.className = "producto-media";
    const img = document.createElement("img");
    img.src = item.imagen || FALLBACK_IMAGE;
    img.alt = item.nombre || "";
    img.loading = "lazy";
    img.decoding = "async";
    img.addEventListener("error", () => { img.src = FALLBACK_IMAGE; }, { once: true });
    media.append(img);

    let badgeTexto = "";
    let badgeClase = "producto-badge";
    if (agotado) {
        badgeTexto = "Agotado";
        badgeClase += " badge-agotado";
    } else if (esCombo && item.destacado) {
        badgeTexto = "★ Más popular";
        badgeClase += " badge-popular";
    } else if (esCombo && Number(item.descuento) > 0) {
        badgeTexto = `-${Number(item.descuento)}%`;
    } else if (esCombo) {
        badgeTexto = "Combo";
    }
    if (badgeTexto) {
        const badge = document.createElement("span");
        badge.className = badgeClase;
        badge.textContent = badgeTexto;
        media.append(badge);
    }

    const info = document.createElement("div");
    info.className = "producto-info";

    const marca = document.createElement("span");
    marca.className = "producto-marca";
    marca.textContent = esCombo ? "Combo Streaming" : (item.categoria || "Cuenta Streaming");
    info.append(marca);

    const nombre = document.createElement("h3");
    nombre.className = "producto-nombre";
    nombre.textContent = item.nombre || "";
    info.append(nombre);

    if (esCombo && Array.isArray(item.servicios) && item.servicios.length > 0) {
        const etiquetas = document.createElement("ul");
        etiquetas.className = "producto-etiquetas";
        item.servicios.slice(0, 6).forEach(servicio => {
            const li = document.createElement("li");
            li.textContent = servicio;
            etiquetas.append(li);
        });
        info.append(etiquetas);
    } else if (item.descripcion) {
        const descripcion = document.createElement("p");
        descripcion.className = "producto-descripcion";
        descripcion.textContent = item.descripcion;
        info.append(descripcion);
    }

    const disponibilidad = document.createElement("span");
    disponibilidad.className = `producto-availability${agotado ? " is-out" : ""}`;
    disponibilidad.textContent = agotado ? "No disponible" : "Disponible · Entrega inmediata";
    info.append(disponibilidad);

    const precios = document.createElement("div");
    precios.className = "producto-prices";
    if (esCombo && Number(item.descuento) > 0) {
        const anterior = document.createElement("span");
        anterior.className = "precio-anterior";
        anterior.textContent = formatCOP(Math.round((Number(item.precio) || 0) / (1 - Number(item.descuento) / 100)));
        precios.append(anterior);
    }
    const precio = document.createElement("span");
    precio.className = "precio";
    precio.textContent = formatCOP(item.precio);
    precios.append(precio);
    info.append(precios);

    const boton = document.createElement("button");
    boton.type = "button";
    boton.className = "btn-agregar";
    if (agotado) {
        boton.disabled = true;
        boton.textContent = "Agotado";
    } else {
        boton.textContent = esCombo ? "Agregar al carrito" : "Comprar";
        boton.addEventListener("click", () => agregarAlCarrito(esCombo ? "combo" : "producto", item.id));
    }
    info.append(boton);

    card.append(media, info);
    return card;
}

function pintarCategorias() {
    const contenedor = $("category-filters");
    if (!contenedor) return;
    const categorias = [...new Set(
        state.productos
            .map(producto => String(producto.categoria || "").trim())
            .filter(Boolean)
    )].sort((a, b) => a.localeCompare(b, "es", { sensitivity: "base" }));

    if (state.categoriaActiva && !categorias.includes(state.categoriaActiva)) state.categoriaActiva = "";
    const opciones = [{ key: "", label: "Todos" }, ...categorias.map(cat => ({ key: cat, label: cat }))];

    contenedor.replaceChildren(...opciones.map(opcion => {
        const boton = document.createElement("button");
        boton.type = "button";
        boton.className = `chip${state.categoriaActiva === opcion.key ? " is-active" : ""}`;
        boton.setAttribute("aria-pressed", String(state.categoriaActiva === opcion.key));
        boton.textContent = opcion.label;
        boton.addEventListener("click", () => {
            state.categoriaActiva = opcion.key;
            pintarCategorias();
            pintarCatalogo();
        });
        return boton;
    }));
    contenedor.hidden = categorias.length === 0;
}

function pintarCatalogo() {
    const contenedor = $("productos");
    const estado = $("products-status");
    if (!contenedor) return;

    const termino = normalizeText(state.busqueda);
    const visibles = state.productos
        .filter(producto => !state.categoriaActiva || String(producto.categoria || "").trim() === state.categoriaActiva)
        .filter(producto => productoCoincide(producto, termino));

    if (estado) {
        estado.textContent = visibles.length === 0
            ? ""
            : `${visibles.length} ${visibles.length === 1 ? "servicio disponible" : "servicios disponibles"}`;
    }

    if (visibles.length === 0) {
        contenedor.replaceChildren(crearEstadoVacio(
            termino ? "Sin resultados" : "Aún no hay productos disponibles",
            termino
                ? `No encontramos productos para «${state.busqueda}». Prueba con otro nombre.`
                : "El catálogo se está actualizando. Vuelve pronto."
        ));
        return;
    }
    contenedor.replaceChildren(...visibles.map(producto => crearTarjeta(producto, false)));
}

function pintarCombos() {
    const contenedor = $("combos-grid");
    const estado = $("combos-status");
    if (!contenedor) return;

    const termino = normalizeText(state.busqueda);
    const visibles = state.combos
        .filter(combo => combosCoincide(combo, termino))
        .sort((a, b) => Number(Boolean(b.destacado)) - Number(Boolean(a.destacado)));

    if (estado) {
        estado.textContent = visibles.length === 0
            ? "Aún no hay combos publicados. Mientras tanto, revisa nuestro catálogo de servicios."
            : `${visibles.length} ${visibles.length === 1 ? "combo disponible" : "combos disponibles"}`;
    }
    contenedor.hidden = visibles.length === 0;
    contenedor.replaceChildren(...visibles.map(combo => crearTarjeta(combo, true)));
}

function pintarCatalogoCompleto() {
    pintarCategorias();
    pintarCatalogo();
    pintarCombos();
}

/* ---------- Catálogo local de respaldo ----------
   Se usa cuando la API no está disponible para que el catálogo
   siempre se muestre en las páginas de la tienda. */
const CATALOGO_RESPALDO = [
    {
        id: 1,
        nombre: "Netflix Pantalla x30",
        descripcion: "(NO MODIFICAR PERFILES NI CONTRASEÑA DE LA CUENTA PARA EVITAR BLOQUEOS)",
        precio: 15000,
        imagen: "/uploads/1797458216025-1e0731a163f3.jpg",
        agotado: false,
        categoria: ""
    },
    {
        id: 2,
        nombre: "Disney+ Standar",
        descripcion: "(NO MODIFICAR PERFILES NI CONTRASEÑA DE LA CUENTA PARA EVITAR BLOQUEOS)",
        precio: 6000,
        imagen: "/uploads/1797458247125-2910473b5171.png",
        agotado: false,
        categoria: ""
    },
    {
        id: 3,
        nombre: "Spotify Premium",
        descripcion: "Cuenta 1 mes - Individual (NO MODIFICAR PERFILES NI CONTRASEÑA DE LA CUENTA PARA EVITAR BLOQUEOS)",
        precio: 15000,
        imagen: "/uploads/1795645559571-24ba3e234485.png",
        agotado: false,
        categoria: ""
    },
    {
        id: 4,
        nombre: "HBO Max",
        descripcion: "Pantalla x1 mes (NO MODIFICAR PERFILES NI CONTRASEÑA DE LA CUENTA PARA EVITAR BLOQUEOS)",
        precio: 8000,
        imagen: "/uploads/1795645647087-1e5c893df84e.png",
        agotado: false,
        categoria: ""
    },
    {
        id: 5,
        nombre: "Crunchyroll Premium",
        descripcion: "Pantalla x1 mes - Sin anuncios (NO MODIFICAR PERFILES NI CONTRASEÑA DE LA CUENTA PARA EVITAR BLOQUEOS)",
        precio: 5000,
        imagen: "/uploads/1795645780582-269bd63d23ac.png",
        agotado: false,
        categoria: ""
    },
    {
        id: 6,
        nombre: "YouTube Premium",
        descripcion: "Cuenta 1 mes - Sin anuncios (NO MODIFICAR PERFILES NI CONTRASEÑA DE LA CUENTA PARA EVITAR BLOQUEOS)",
        precio: 15000,
        imagen: "/uploads/1795645882734-a2d3b21c16be.png",
        agotado: false,
        categoria: ""
    },
    {
        id: 7,
        nombre: "AMAZON PRIME VIDEO",
        descripcion: "(NO MODIFICAR PERFILES NI CONTRASEÑA DE LA CUENTA PARA EVITAR BLOQUEOS)",
        precio: 8000,
        imagen: "/uploads/1797458358133-909f379a9163.png",
        agotado: false,
        categoria: ""
    },
    {
        id: 8,
        nombre: "DISNEY+ PREMIUM",
        descripcion: "(NO MODIFICAR PERFILES NI CONTRASEÑA DE LA CUENTA PARA EVITAR BLOQUEOS)",
        precio: 12000,
        imagen: "/uploads/1797458435807-4abd72ae2686.png",
        agotado: false,
        categoria: ""
    }
];

let distributorStorePromise = null;

async function cargarTiendaDistribuidor() {
    if (!distributorStorePromise) {
        distributorStorePromise = (async () => {
            const response = await fetch(`/api/store/${encodeURIComponent(distributorStoreId)}`);
            const data = await response.json();
            if (!response.ok) throw new Error(data.error || "No se pudo cargar la tienda del distribuidor.");
            if (!Array.isArray(data.products) || !data.paymentAccounts || typeof data.paymentAccounts !== "object") {
                throw new Error("La tienda del distribuidor devolvió datos incompletos.");
            }
            return data;
        })();
    }
    return distributorStorePromise;
}

async function cargarCatalogo() {
    const estado = $("products-status");
    try {
        let productos;
        let combos;
        if (distributorStoreId) {
            const data = await cargarTiendaDistribuidor();
            productos = data.products;
            combos = data.combos || [];
            aplicarBranding(data.branding || { name: data.name });
            configurarWhatsApp(data.paymentAccounts.whatsapp);
        } else {
            const [productosRes, combosRes] = await Promise.all([
                fetch("/api/products", { credentials: "same-origin" }),
                fetch("/api/combos", { credentials: "same-origin" })
            ]);
            if (!productosRes.ok) throw new Error("No se pudo cargar el catálogo.");
            productos = await productosRes.json();
            combos = combosRes.ok ? await combosRes.json() : [];
        }
        state.productos = Array.isArray(productos) && productos.length > 0 ? productos : CATALOGO_RESPALDO;
        state.combos = Array.isArray(combos) ? combos : [];
        pintarCatalogoCompleto();
        renderCarrito();
    } catch (error) {
        // Si la API no responde, mostramos el catálogo local de respaldo.
        state.productos = CATALOGO_RESPALDO;
        state.combos = [];
        pintarCatalogoCompleto();
        renderCarrito();
    }
}

/* ---------- Medios de pago ---------- */
const METODOS_BASE = [
    { id: "nequi", nombre: "Nequi", logoClass: "payment-logo-nequi" },
    { id: "daviplata", nombre: "Daviplata", logoClass: "payment-logo-daviplata" },
    { id: "breb", nombre: "Bre-B", logoClass: "payment-logo-breb" }
];

function normalizarNombreMetodo(value) {
    return normalizeText(value).replace(/[^a-z0-9]+/g, " ").trim();
}

function deduplicarMetodos(metodos) {
    const porNombre = new Map();
    metodos.forEach(metodo => {
        if (!metodo) return;
        const clave = normalizarNombreMetodo(metodo.nombre) || String(metodo.id || "");
        if (!clave) return;
        const existente = porNombre.get(clave);
        if (!existente) {
            porNombre.set(clave, metodo);
            return;
        }
        const nuevoTiene = Boolean(String(metodo.cuenta || "").trim());
        const actualTiene = Boolean(String(existente.cuenta || "").trim());
        if (!actualTiene && nuevoTiene) porNombre.set(clave, metodo);
    });
    return [...porNombre.values()];
}

function aplicarColorMetodoPago(logo, color) {
    const value = String(color || "").trim();
    if (!/^#[0-9a-fA-F]{6}$/.test(value)) return false;
    logo.style.color = value;
    logo.style.background = `${value}1f`;
    return true;
}

function obtenerMetodosPagoDisponibles() {
    return deduplicarMetodos([
        ...METODOS_BASE.map(metodo => ({
            ...metodo,
            nombre: String(state.cuentasPago[`${metodo.id}Nombre`] || metodo.nombre).trim() || metodo.nombre,
            cuenta: state.cuentasPago[metodo.id]
        })),
        ...(Array.isArray(state.cuentasPago.metodosAdicionales)
            ? state.cuentasPago.metodosAdicionales.map(metodo => ({
                id: metodo.id,
                nombre: metodo.nombre,
                cuenta: metodo.cuenta,
                color: metodo.color,
                logoClass: "payment-logo-extra"
            }))
            : [])
    ]);
}

function metodosConCuenta() {
    return obtenerMetodosPagoDisponibles().filter(metodo => String(metodo.cuenta || "").trim());
}

async function copiarAlPortapapeles(texto) {
    if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(texto);
        return;
    }
    const temp = document.createElement("textarea");
    temp.value = texto;
    temp.style.position = "fixed";
    temp.style.opacity = "0";
    document.body.append(temp);
    temp.select();
    document.execCommand("copy");
    temp.remove();
}

function crearTarjetaMedioPago(metodo) {
    const card = document.createElement("div");
    card.className = "payment-card";

    const logo = document.createElement("span");
    logo.className = `payment-logo ${metodo.logoClass || "payment-logo-extra"}`;
    logo.textContent = metodo.nombre;
    logo.setAttribute("aria-hidden", "true");
    aplicarColorMetodoPago(logo, metodo.color);

    const info = document.createElement("div");
    info.className = "payment-info";
    const nombre = document.createElement("strong");
    nombre.textContent = metodo.nombre;
    const cuenta = document.createElement("span");
    cuenta.textContent = String(metodo.cuenta).trim();
    const estado = document.createElement("span");
    estado.className = "payment-copy-status";
    info.append(nombre, cuenta, estado);

    const copiar = document.createElement("button");
    copiar.type = "button";
    copiar.className = "cuenta-copy-btn";
    copiar.textContent = "Copiar";
    copiar.setAttribute("aria-label", `Copiar cuenta de ${metodo.nombre}`);
    copiar.addEventListener("click", async () => {
        try {
            await copiarAlPortapapeles(String(metodo.cuenta).trim());
            estado.textContent = "Copiado ✓";
            setTimeout(() => { estado.textContent = ""; }, 2000);
        } catch {
            estado.textContent = "Copia el número manualmente";
        }
    });

    card.append(logo, info, copiar);
    return card;
}

function renderMediosPago() {
    const contenedor = $("metodos-pago-lista");
    if (contenedor) {
        const disponibles = metodosConCuenta();
        if (disponibles.length === 0) {
            const aviso = document.createElement("p");
            aviso.className = "payment-setup-notice";
            aviso.textContent = "El administrador aún no ha configurado las cuentas de pago.";
            contenedor.replaceChildren(aviso);
        } else {
            contenedor.replaceChildren(...disponibles.map(crearTarjetaMedioPago));
        }
    }

    const footerPagos = $("footer-payments");
    if (footerPagos) {
        const nombres = metodosConCuenta().map(metodo => metodo.nombre);
        if (nombres.length === 0) {
            const pill = document.createElement("span");
            pill.className = "footer-payment-pill";
            pill.textContent = "Pago por transferencia";
            footerPagos.replaceChildren(pill);
        } else {
            footerPagos.replaceChildren(...nombres.map(nombre => {
                const pill = document.createElement("span");
                pill.className = "footer-payment-pill";
                pill.textContent = nombre;
                return pill;
            }));
        }
    }
}

function renderCuentasPagoModal() {
    const lista = $("cuentas-pago-list");
    if (!lista) return;
    const disponibles = metodosConCuenta();
    if (disponibles.length === 0) {
        const aviso = document.createElement("p");
        aviso.className = "cuentas-pago-hint";
        aviso.textContent = "Aún no hay cuentas de pago configuradas.";
        lista.replaceChildren(aviso);
        return;
    }
    lista.replaceChildren(...disponibles.map(metodo => {
        const item = document.createElement("div");
        item.className = "cuenta-pago-item";

        const logo = document.createElement("span");
        logo.className = `payment-logo ${metodo.logoClass || "payment-logo-extra"}`;
        logo.textContent = metodo.nombre;
        logo.setAttribute("aria-hidden", "true");
        aplicarColorMetodoPago(logo, metodo.color);

        const info = document.createElement("span");
        info.className = "cuenta-pago-info";
        const nombre = document.createElement("strong");
        nombre.textContent = metodo.nombre;
        const numero = document.createElement("span");
        numero.className = "cuenta-pago-numero";
        numero.textContent = String(metodo.cuenta).trim();
        info.append(nombre, numero);

        const copiar = document.createElement("button");
        copiar.type = "button";
        copiar.className = "cuenta-copy-btn";
        copiar.textContent = "Copiar";
        copiar.addEventListener("click", async () => {
            try {
                await copiarAlPortapapeles(String(metodo.cuenta).trim());
                copiar.textContent = "Copiado ✓";
                setTimeout(() => { copiar.textContent = "Copiar"; }, 2000);
            } catch {
                toast("Selecciona el número y cópialo manualmente.", "error");
            }
        });

        item.append(logo, info, copiar);
        return item;
    }));
}

function renderMetodosPagoCheckout() {
    const contenedor = $("metodos-pago");
    if (!contenedor) return;
    contenedor.replaceChildren();
    const disponibles = obtenerMetodosPagoDisponibles();

    const marcarSeleccion = () => {
        contenedor.querySelectorAll(".metodo-pago").forEach(label => {
            const radio = label.querySelector('input[name="metodo-pago"]');
            label.classList.toggle("is-seleccionado", Boolean(radio?.checked));
        });
    };

    disponibles.forEach(metodo => {
        const cuenta = String(metodo.cuenta || "").trim();
        const tieneCuenta = Boolean(cuenta);
        const label = document.createElement("label");
        label.className = `metodo-pago${tieneCuenta ? "" : " metodo-pago-inactivo"}`;

        const radio = document.createElement("input");
        radio.type = "radio";
        radio.name = "metodo-pago";
        radio.value = metodo.id;
        radio.disabled = !tieneCuenta;
        if (tieneCuenta && !contenedor.querySelector('input[name="metodo-pago"]:checked')) radio.checked = true;
        radio.addEventListener("change", marcarSeleccion);

        const logo = document.createElement("span");
        logo.className = `payment-logo ${metodo.logoClass}`;
        logo.textContent = metodo.nombre;
        logo.setAttribute("aria-hidden", "true");
        aplicarColorMetodoPago(logo, metodo.color);

        const info = document.createElement("span");
        info.className = "metodo-pago-info";
        const nombre = document.createElement("strong");
        nombre.textContent = metodo.nombre;
        const numero = document.createElement("span");
        numero.textContent = tieneCuenta ? cuenta : "No configurado";
        info.append(nombre, numero);

        label.append(radio, logo, info);
        contenedor.append(label);
    });

    if (!disponibles.some(metodo => String(metodo.cuenta || "").trim())) {
        const aviso = document.createElement("p");
        aviso.className = "payment-setup-notice";
        aviso.textContent = "El administrador aún no ha configurado las cuentas de pago.";
        contenedor.append(aviso);
    }
    marcarSeleccion();
}

function configurarWhatsApp(numero) {
    const wa = String(numero || "").trim();
    const valido = /^[0-9]{8,15}$/.test(wa);
    const enlace = valido ? `https://wa.me/${wa}` : "";
    const flotante = $("btn-whatsapp");
    if (flotante) {
        if (valido) {
            flotante.href = enlace;
            flotante.hidden = false;
        } else {
            flotante.hidden = true;
        }
    }
    const footerLink = $("footer-whatsapp-link");
    if (footerLink) {
        if (valido) {
            footerLink.href = enlace;
            footerLink.textContent = "Escríbenos por WhatsApp";
            footerLink.hidden = false;
        } else {
            footerLink.hidden = true;
        }
    }
    const socialWhats = $("social-whatsapp");
    if (socialWhats) socialWhats.href = valido ? enlace : "#ayuda";
    ["social-facebook", "social-youtube", "social-tiktok"].forEach(id => {
        const nodo = $(id);
        if (nodo && valido) nodo.href = enlace;
    });
    return valido;
}

async function cargarCuentasPago() {
    const contenedor = $("metodos-pago");
    try {
        let data;
        if (distributorStoreId) {
            data = (await cargarTiendaDistribuidor()).paymentAccounts;
        } else {
            const response = await fetch("/api/payment-accounts");
            data = await response.json();
            if (!response.ok) throw new Error(data.error || "No se pudieron cargar las cuentas de pago.");
        }
        state.cuentasPago = data && typeof data === "object" ? data : {};
        configurarWhatsApp(state.cuentasPago.whatsapp);
        renderMediosPago();
        renderCuentasPagoModal();
        renderMetodosPagoCheckout();
    } catch (error) {
        if (contenedor) {
            contenedor.replaceChildren();
            const aviso = document.createElement("p");
            aviso.className = "payment-setup-notice";
            aviso.textContent = error.message;
            contenedor.append(aviso);
        }
        const lista = $("metodos-pago-lista");
        if (lista) {
            const aviso = document.createElement("p");
            aviso.className = "payment-setup-notice";
            aviso.textContent = error.message;
            lista.replaceChildren(aviso);
        }
    }
}

/* ---------- Checkout ---------- */
function renderResumenCheckout() {
    const contenedor = $("checkout-summary");
    if (!contenedor) return;
    const filas = state.carrito.map(item => {
        const fila = document.createElement("div");
        fila.className = "checkout-summary-row";
        const label = document.createElement("span");
        label.textContent = `${item.cantidad} × ${item.nombre}`;
        const valor = document.createElement("span");
        valor.textContent = formatCOP(item.precio * item.cantidad);
        fila.append(label, valor);
        return fila;
    });
    const total = document.createElement("div");
    total.className = "checkout-summary-row is-total";
    const totalLabel = document.createElement("span");
    totalLabel.textContent = "Total a pagar";
    const totalValor = document.createElement("span");
    totalValor.textContent = formatCOP(totalCarrito());
    total.append(totalLabel, totalValor);
    contenedor.replaceChildren(...filas, total);
}

function limpiarVistaPreviaComprobante() {
    if (state.comprobantePreviewUrl) {
        URL.revokeObjectURL(state.comprobantePreviewUrl);
        state.comprobantePreviewUrl = null;
    }
    const preview = $("comprobante-preview");
    if (preview) {
        preview.removeAttribute("src");
        preview.hidden = true;
    }
}

const EMAIL_RE = /^[A-Za-z0-9.!#$%&'*+/=?^_`{|}~-]+@[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?(?:\.[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?)+$/;

async function enviarPedido(event) {
    event.preventDefault();
    const estado = $("order-status");
    const boton = $("btn-confirmar-pedido");
    const inputNombre = $("nombre-cliente");
    const inputEmail = $("email-cliente");
    const comprobante = $("comprobante-pago");
    const metodoPago = document.querySelector('input[name="metodo-pago"]:checked');

    if (state.carrito.length === 0) {
        estado.textContent = "Tu carrito está vacío.";
        return;
    }
    const agotados = state.carrito.filter(item => Boolean(buscarEnCatalogo(item)?.agotado));
    if (agotados.length > 0) {
        estado.textContent = `Quita del carrito los productos agotados: ${agotados.map(item => item.nombre).join(", ")}.`;
        return;
    }
    const nombre = inputNombre.value.trim();
    const email = inputEmail.value.trim();
    if (!nombre) {
        estado.textContent = "Escribe tu nombre para continuar.";
        inputNombre.focus();
        return;
    }
    if (!EMAIL_RE.test(email) || email.length > 254) {
        estado.textContent = "Escribe un correo electrónico válido.";
        inputEmail.focus();
        return;
    }
    if (!metodoPago) {
        estado.textContent = "Selecciona un método de pago configurado.";
        return;
    }
    if (!comprobante.files[0]) {
        estado.textContent = "Adjunta la imagen del comprobante de pago.";
        comprobante.focus();
        return;
    }

    boton.disabled = true;
    estado.textContent = "Registrando tu pedido...";
    try {
        const formData = new FormData();
        formData.append("nombre", nombre);
        formData.append("email", email);
        formData.append("metodoPago", metodoPago.value);
        formData.append("productos", JSON.stringify(state.carrito.map(item => ({
            id: item.id,
            cantidad: item.cantidad,
            ...(item.tipo === "combo" ? { tipo: "combo" } : {})
        }))));
        const referencia = $("referencia-pago")?.value.trim();
        if (referencia) formData.append("referencia", referencia);
        formData.append("comprobante", comprobante.files[0]);

        const orderUrl = distributorStoreId
            ? `/api/store/${encodeURIComponent(distributorStoreId)}/orders`
            : "/api/orders";
        const response = await fetch(orderUrl, { method: "POST", body: formData });
        const data = await response.json();
        if (!response.ok) throw new Error(data.error || "No se pudo registrar el pedido.");

        state.carrito = [];
        guardarCarrito();
        renderCarrito();
        $("order-form").reset();
        limpiarVistaPreviaComprobante();
        renderMetodosPagoCheckout();
        cerrarCheckout();
        abrirSeguimiento({ id: data.id, token: data.trackingToken });
        toast(`Pedido ${data.id} registrado correctamente.`);
    } catch (error) {
        estado.textContent = error.message;
    } finally {
        boton.disabled = false;
    }
}

/* ---------- Seguimiento del pedido ---------- */
function abrirSeguimiento(pedido) {
    state.pedidoActual = pedido;
    $("tracking-id").textContent = `Número de pedido: ${pedido.id}`;
    $("tracking-status").textContent = `Pedido recibido. Esperando la respuesta del ${orderResponsible}...`;
    $("tracking-warning").hidden = true;
    $("btn-cerrar-seguimiento").hidden = true;
    $("delivery-response").hidden = true;
    $("modal-estado-pedido").classList.remove("oculto");
    consultarEstadoPedido(pedido);
    if (state.seguimientoTimer) clearInterval(state.seguimientoTimer);
    state.seguimientoTimer = setInterval(() => consultarEstadoPedido(pedido), 5000);
}

async function consultarEstadoPedido(pedido) {
    if (!pedido) return;
    try {
        const response = await fetch(`/api/orders/${encodeURIComponent(pedido.id)}/status`, {
            headers: { Authorization: `Bearer ${pedido.token}` },
            cache: "no-store"
        });
        const data = await response.json();
        if (!response.ok) throw new Error(data.error || "No se pudo consultar el pedido.");

        if (data.status === "delivered") {
            $("tracking-status").textContent = `El ${orderResponsible} entregó tu pedido. Los datos están disponibles aquí abajo.`;
            $("tracking-warning").hidden = false;
            $("btn-cerrar-seguimiento").hidden = false;
            $("delivery-text").textContent = data.deliveryText || "";
            $("delivery-response").hidden = false;
            if (state.seguimientoTimer) {
                clearInterval(state.seguimientoTimer);
                state.seguimientoTimer = null;
            }
        } else {
            $("tracking-status").textContent = `Pedido recibido. Esperando la entrega del ${orderResponsible}.`;
            $("tracking-warning").hidden = true;
            $("btn-cerrar-seguimiento").hidden = true;
        }
    } catch (error) {
        $("tracking-status").textContent = `${error.message} Volveremos a intentar automáticamente.`;
    }
}

/* ---------- Carrito lateral y modales ---------- */
function abrirCarrito() {
    renderCarrito();
    const overlay = $("cart-overlay");
    const drawer = $("cart-drawer");
    if (overlay) overlay.hidden = false;
    if (drawer) drawer.hidden = false;
    document.body.style.overflow = "hidden";
    $("btn-cerrar-carrito")?.focus();
}

function cerrarCarrito() {
    const overlay = $("cart-overlay");
    const drawer = $("cart-drawer");
    if (overlay) overlay.hidden = true;
    if (drawer) drawer.hidden = true;
    document.body.style.overflow = "";
    $("btn-carrito")?.focus();
}

function abrirCheckout() {
    if (state.carrito.length === 0) {
        toast("Agrega al menos un producto para finalizar tu pedido.", "error");
        return;
    }
    cerrarCarrito();
    renderResumenCheckout();
    renderMetodosPagoCheckout();
    $("order-status").textContent = "";
    $("modal-checkout").classList.remove("oculto");
    document.body.style.overflow = "hidden";
    $("nombre-cliente").focus();
}

function cerrarCheckout() {
    const modal = $("modal-checkout");
    if (!modal.classList.contains("oculto")) {
        modal.classList.add("oculto");
        if ($("cart-drawer")?.hidden !== false) document.body.style.overflow = "";
    }
}

function abrirModal(id) {
    const modal = $(id);
    if (!modal) return;
    modal.classList.remove("oculto");
    document.body.style.overflow = "hidden";
}

function cerrarModal(id) {
    const modal = $(id);
    if (!modal) return;
    modal.classList.add("oculto");
    if ($("cart-drawer")?.hidden !== false) document.body.style.overflow = "";
}

/* ---------- Textos legales ---------- */
const LEGAL = {
    privacidad: {
        titulo: "Política de privacidad",
        bloques: [
            ["p", "En STREAMING usamos tus datos personales únicamente para gestionar tu pedido, confirmar tu pago y entregarte el acceso al servicio que compraste."],
            ["h3", "Datos que recopilamos"],
            ["ul", [
                "Nombre y correo electrónico que escribes en el checkout.",
                "Comprobante de pago y referencia que adjuntas para validar tu compra.",
                "Productos y cantidades de tu pedido.",
                "Un identificador de visita anónimo para medir el uso de la tienda."
            ]],
            ["h3", "Cómo los usamos"],
            ["p", "Tu información se emplea para procesar y entregar el pedido, responder solicitudes de soporte y mejorar el catálogo. No vendemos ni compartimos tus datos con terceros ajenos a la operación."],
            ["h3", "Conservación y seguridad"],
            ["p", "Los pedidos se conservan mientras exista tu relación comercial con la tienda. Aplicamos medidas técnicas de protección y acceso restringido a la administración para evitar accesos no autorizados."],
            ["h3", "Tus derechos"],
            ["p", "Puedes solicitar la consulta, corrección o eliminación de tus datos escribiéndonos por WhatsApp desde el botón de contacto."]
        ]
    },
    terminos: {
        titulo: "Términos y condiciones",
        bloques: [
            ["p", "Al comprar en STREAMING aceptas los siguientes términos, aplicables a los productos y combos publicados en la tienda."],
            ["h3", "Productos y precios"],
            ["ul", [
                "Los precios se expresan en pesos colombianos (COP) y corresponden al valor publicado al momento de la compra.",
                "La disponibilidad de cada servicio se muestra en la tarjeta del producto y puede cambiar sin previo aviso.",
                "Los combos reúnen varios servicios y su precio corresponde al paquete publicado."
            ]],
            ["h3", "Pagos y entregas"],
            ["ul", [
                "El pedido se confirma después de verificar el comprobante de pago con una cuenta configurada por la tienda.",
                "La entrega de los datos de acceso se realiza en la página de seguimiento del pedido.",
                "Los tiempos de entrega pueden variar según la verificación del pago."
            ]],
            ["h3", "Uso de los servicios"],
            ["p", "Los datos de acceso son personales e intransferibles. El cliente se compromete a no compartirlos ni revenderlos. La tienda puede suspender el servicio ante un uso indebido."],
            ["h3", "Soporte"],
            ["p", "Cualquier problema con tu pedido debes reportarlo antes de que finalice la vigencia del servicio contratado, usando el contacto de WhatsApp publicado en la tienda."]
        ]
    }
};

function abrirLegal(clave) {
    const contenido = LEGAL[clave];
    if (!contenido) return;
    $("legal-title").textContent = contenido.titulo;
    const body = $("legal-body");
    const nodos = contenido.bloques.map(([tipo, datos]) => {
        if (tipo === "ul") {
            const ul = document.createElement("ul");
            datos.forEach(item => {
                const li = document.createElement("li");
                li.textContent = item;
                ul.append(li);
            });
            return ul;
        }
        const elemento = document.createElement(tipo);
        elemento.textContent = datos;
        return elemento;
    });
    body.replaceChildren(...nodos);
    abrirModal("modal-legal");
}

/* ---------- Arte del banner ---------- */
function rutaHeroValida(value) {
    return /^\/uploads\/[A-Za-z0-9_-]+\.(?:jpg|jpeg|png|webp)$/i.test(String(value || ""));
}

function pintarHeroArt() {
    const contenedor = $("hero-art");
    if (!contenedor) return;
    const heroImages = Array.isArray(state.heroImages) ? state.heroImages : [];
    const imagenHero = index => (rutaHeroValida(heroImages[index]) ? heroImages[index] : "");
    const piezas = [
        { clase: "art-1", etiqueta: "NETFLIX", personalizada: Boolean(imagenHero(0)), imagen: imagenHero(0) || state.productos[0]?.imagen },
        { clase: "art-2", etiqueta: "PRIME VIDEO", personalizada: Boolean(imagenHero(1)), imagen: imagenHero(1) || state.productos[2]?.imagen },
        { clase: "art-3", etiqueta: "MAX", personalizada: Boolean(imagenHero(2)), imagen: imagenHero(2) || state.productos[1]?.imagen },
        { clase: "art-4", etiqueta: "Disney+", personalizada: Boolean(imagenHero(3)), imagen: imagenHero(3) || state.productos[3]?.imagen }
    ];
    contenedor.replaceChildren(...piezas.map(pieza => {
        const card = document.createElement("div");
        card.className = `art-card ${pieza.clase}`;
        if (pieza.imagen) {
            const img = document.createElement("img");
            img.src = pieza.imagen;
            img.alt = "";
            img.loading = "lazy";
            img.addEventListener("error", () => img.remove(), { once: true });
            card.append(img);
        }
        if (!pieza.personalizada) {
            const label = document.createElement("span");
            label.textContent = pieza.etiqueta;
            label.style.position = "relative";
            label.style.zIndex = "1";
            label.style.padding = "0 10px";
            label.style.textAlign = "center";
            label.style.fontSize = pieza.clase === "art-4" ? "12px" : "14px";
            card.append(label);
        }
        return card;
    }));
}

/* ---------- Identidad de la tienda ---------- */
const BRANDING_KEY = distributorStoreId ? `tienda-branding-${distributorStoreId}` : "tienda-branding";

function aplicarBranding(branding) {
    const heroImages = Array.isArray(branding?.heroImages) ? branding.heroImages : [];
    state.heroImages = [0, 1, 2, 3].map(index => (rutaHeroValida(heroImages[index]) ? heroImages[index] : ""));
    pintarHeroArt();
    const nombre = String(branding?.name || "").trim();
    if (nombre) {
        const titulo = $("store-brand-name");
        if (titulo) titulo.textContent = nombre;
        const nombreFooter = $("footer-brand-name");
        if (nombreFooter) nombreFooter.textContent = nombre;
        document.title = `${nombre} · Tu entretenimiento, en un solo lugar`;
    }
    const favicon = $("page-favicon");
    const faviconPath = String(branding?.favicon || "");
    if (favicon) {
        favicon.href = /^\/uploads\/[A-Za-z0-9_-]+\.(?:jpg|jpeg|png|webp)$/i.test(faviconPath) ? faviconPath : "data:,";
    }
    const logo = $("store-brand-logo");
    const marca = document.querySelector(".store-brand-mark");
    const logoPath = String(branding?.logo || "");
    if (!logo || !marca) return;
    if (!/^\/uploads\/[A-Za-z0-9_-]+\.(?:jpg|jpeg|png|webp)$/i.test(logoPath)) {
        logo.removeAttribute("src");
        logo.hidden = true;
        marca.hidden = false;
        return;
    }
    logo.onerror = () => {
        logo.removeAttribute("src");
        logo.hidden = true;
        marca.hidden = false;
    };
    logo.src = logoPath;
    logo.hidden = false;
    marca.hidden = true;
}

async function cargarBranding() {
    try {
        const cached = JSON.parse(localStorage.getItem(BRANDING_KEY) || "null");
        if (cached && typeof cached === "object") aplicarBranding(cached);
    } catch { /* sin caché */ }
    if (distributorStoreId) return;
    try {
        const response = await fetch("/api/store-branding", { cache: "no-store" });
        if (!response.ok) return;
        const branding = await response.json();
        aplicarBranding(branding);
        try { localStorage.setItem(BRANDING_KEY, JSON.stringify(branding)); } catch { /* ignorar */ }
    } catch { /* se conserva la identidad por defecto */ }
}

/* ---------- Visitas ---------- */
function registrarVisita() {
    const storageKey = distributorStoreId ? `visita-registrada-${distributorStoreId}` : "visita-registrada";
    try {
        const ultima = Number(sessionStorage.getItem(storageKey) || 0);
        if (ultima && Date.now() - ultima < 30 * 60 * 1000) return;
        sessionStorage.setItem(storageKey, String(Date.now()));
    } catch { /* sin sessionStorage */ }
    fetch("/api/visits", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ store: distributorStoreId || "main" })
    }).catch(() => {});
}

/* ---------- Eventos de interfaz ---------- */
function buscarEnCatalogoYDesplazar() {
    const input = $("catalog-search");
    state.busqueda = input ? input.value.trim() : "";
    pintarCatalogo();
    pintarCombos();
    document.getElementById("catalogo")?.scrollIntoView({ behavior: "smooth", block: "start" });
}

/* ---------- Filas tipo carrusel ---------- */
const filasCarruselObs = new Map();

function actualizarFlechaFila(contenedor, direccion) {
    const boton = document.querySelector(`[data-row-scroll="${direccion}"][data-row-target="${contenedor.id}"]`);
    if (!boton) return;
    const maximo = Math.max(0, contenedor.scrollWidth - contenedor.clientWidth);
    boton.disabled = direccion === "prev"
        ? contenedor.scrollLeft <= 4
        : contenedor.scrollLeft >= maximo - 4;
}

function actualizarFlechasFila(contenedor) {
    if (!contenedor) return;
    actualizarFlechaFila(contenedor, "prev");
    actualizarFlechaFila(contenedor, "next");
}

function inicializarFilasCarrusel() {
    document.querySelectorAll(".row-track").forEach(contenedor => {
        if (!contenedor.id || filasCarruselObs.has(contenedor)) return;
        const actualizar = () => {
            actualizarFlechasFila(contenedor);
            if (contenedor.style.display !== "none" && contenedor.hidden) {
                contenedor.hidden = false;
            }
        };
        contenedor.addEventListener("scroll", () => actualizarFlechasFila(contenedor), { passive: true });
        window.addEventListener("resize", actualizar);
        if ("ResizeObserver" in window) {
            const observador = new ResizeObserver(actualizar);
            observador.observe(contenedor);
            filasCarruselObs.set(contenedor, observador);
        }
        actualizar();
    });

    document.querySelectorAll("[data-row-scroll]").forEach(boton => {
        boton.addEventListener("click", () => {
            const contenedor = document.getElementById(boton.dataset.rowTarget || "");
            if (!contenedor) return;
            const paso = Math.max(contenedor.clientWidth * 0.8, 240);
            contenedor.scrollBy({
                left: boton.dataset.rowScroll === "prev" ? -paso : paso,
                behavior: "smooth"
            });
        });
    });
}

function inicializarEventos() {
    const header = $("site-header");
    if (header) {
        const alDesplazar = () => header.classList.toggle("is-scrolled", window.scrollY > 8);
        window.addEventListener("scroll", alDesplazar, { passive: true });
        alDesplazar();
    }

    /* Menú móvil */
    const btnMenu = $("btn-menu");
    const menu = $("mobile-menu");
    if (btnMenu && menu) {
        const cerrarMenu = () => {
            menu.hidden = true;
            btnMenu.setAttribute("aria-expanded", "false");
            btnMenu.setAttribute("aria-label", "Abrir menú");
        };
        btnMenu.addEventListener("click", () => {
            const abierto = menu.hidden;
            menu.hidden = !abierto;
            btnMenu.setAttribute("aria-expanded", String(abierto));
            btnMenu.setAttribute("aria-label", abierto ? "Cerrar menú" : "Abrir menú");
        });
        menu.querySelectorAll("a").forEach(enlace => enlace.addEventListener("click", cerrarMenu));
        window.addEventListener("resize", () => { if (window.innerWidth > 960) cerrarMenu(); });
    }

    /* Navegación activa */
    const enlacesNav = [...document.querySelectorAll(".main-nav .nav-link")];
    enlacesNav.forEach(enlace => enlace.addEventListener("click", () => {
        enlacesNav.forEach(otro => otro.classList.toggle("is-active", otro === enlace));
    }));

    /* Filas tipo carrusel (catálogo y combos) */
    inicializarFilasCarrusel();

    /* Buscador */
    const inputBuscar = $("catalog-search");
    inputBuscar?.addEventListener("input", event => {
        state.busqueda = event.target.value.trim();
        pintarCatalogo();
        pintarCombos();
    });
    inputBuscar?.addEventListener("keydown", event => {
        if (event.key === "Enter") {
            event.preventDefault();
            buscarEnCatalogoYDesplazar();
        }
    });
    $("btn-buscar")?.addEventListener("click", buscarEnCatalogoYDesplazar);

    /* Ver todos */
    $("btn-ver-todos")?.addEventListener("click", () => {
        state.busqueda = "";
        state.categoriaActiva = "";
        const input = $("catalog-search");
        if (input) input.value = "";
        pintarCatalogoCompleto();
        document.getElementById("catalogo")?.scrollIntoView({ behavior: "smooth", block: "start" });
    });

    /* Promociones */
    $("btn-promociones")?.addEventListener("click", () => {
        document.getElementById("promociones")?.scrollIntoView({ behavior: "smooth", block: "start" });
    });
    $("btn-promo-ahora")?.addEventListener("click", () => {
        const destino = state.combos.length > 0 ? "combos" : "catalogo";
        document.getElementById(destino)?.scrollIntoView({ behavior: "smooth", block: "start" });
    });

    /* Carrito */
    $("btn-carrito")?.addEventListener("click", abrirCarrito);
    $("btn-cerrar-carrito")?.addEventListener("click", cerrarCarrito);
    $("cart-overlay")?.addEventListener("click", cerrarCarrito);
    $("btn-seguir-comprando")?.addEventListener("click", () => {
        cerrarCarrito();
        document.getElementById("catalogo")?.scrollIntoView({ behavior: "smooth", block: "start" });
    });
    $("btn-finalizar")?.addEventListener("click", abrirCheckout);

    /* Checkout */
    $("order-form")?.addEventListener("submit", enviarPedido);
    $("btn-cerrar-checkout")?.addEventListener("click", cerrarCheckout);
    $("modal-checkout")?.addEventListener("click", event => {
        if (event.target === event.currentTarget) cerrarCheckout();
    });

    const comprobante = $("comprobante-pago");
    comprobante?.addEventListener("change", () => {
        const file = comprobante.files[0];
        limpiarVistaPreviaComprobante();
        if (!file) return;
        if (!["image/jpeg", "image/png", "image/webp"].includes(file.type)) {
            comprobante.value = "";
            $("order-status").textContent = "Selecciona un comprobante JPG, PNG o WebP.";
            return;
        }
        if (file.size > 5 * 1024 * 1024) {
            comprobante.value = "";
            $("order-status").textContent = "El comprobante no puede superar 5 MB.";
            return;
        }
        state.comprobantePreviewUrl = URL.createObjectURL(file);
        const preview = $("comprobante-preview");
        preview.src = state.comprobantePreviewUrl;
        preview.hidden = false;
        $("order-status").textContent = "";
    });

    /* Cuentas de pago */
    $("btn-cuentas-pago")?.addEventListener("click", () => {
        renderCuentasPagoModal();
        abrirModal("modal-cuentas-pago");
    });
    $("btn-cerrar-cuentas-pago")?.addEventListener("click", () => cerrarModal("modal-cuentas-pago"));
    $("modal-cuentas-pago")?.addEventListener("click", event => {
        if (event.target === event.currentTarget) cerrarModal("modal-cuentas-pago");
    });

    /* Seguimiento */
    $("btn-cerrar-seguimiento")?.addEventListener("click", () => {
        detenerSeguimiento();
        cerrarModal("modal-estado-pedido");
    });
    $("modal-estado-pedido")?.addEventListener("click", event => {
        if (event.target === event.currentTarget && !$("btn-cerrar-seguimiento").hidden) {
            detenerSeguimiento();
            cerrarModal("modal-estado-pedido");
        }
    });

    /* Legal */
    document.querySelectorAll("[data-legal]").forEach(boton => {
        boton.addEventListener("click", () => abrirLegal(boton.dataset.legal));
    });
    $("btn-cerrar-legal")?.addEventListener("click", () => cerrarModal("modal-legal"));
    $("modal-legal")?.addEventListener("click", event => {
        if (event.target === event.currentTarget) cerrarModal("modal-legal");
    });

    /* Teclado */
    document.addEventListener("keydown", event => {
        if (event.key !== "Escape") return;
        if (!$("cart-drawer")?.hidden) cerrarCarrito();
        if (!$("modal-checkout")?.classList.contains("oculto")) cerrarCheckout();
        if (!$("modal-cuentas-pago")?.classList.contains("oculto")) cerrarModal("modal-cuentas-pago");
        if (!$("modal-legal")?.classList.contains("oculto")) cerrarModal("modal-legal");
        if (!$("modal-estado-pedido")?.classList.contains("oculto") && !$("btn-cerrar-seguimiento").hidden) {
            detenerSeguimiento();
            cerrarModal("modal-estado-pedido");
        }
    });
}

function detenerSeguimiento() {
    if (state.seguimientoTimer) {
        clearInterval(state.seguimientoTimer);
        state.seguimientoTimer = null;
    }
}

/* ---------- Inicialización ---------- */
cargarCarrito();
renderCarrito();
inicializarEventos();
pintarHeroArt();
cargarCatalogo();
cargarCuentasPago();
cargarBranding();
registrarVisita();
