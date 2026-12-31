// 📦 PRODUCTOS - Edita aquí tus productos
const productos = [
    {
        id: 1,
        nombre: "Netflix Premium",
        descripcion: "Cuenta 1 mes - 4 pantallas 4K",
        precio: 150,
        imagen: "https://via.placeholder.com/300x200/E50914/FFFFFF?text=Netflix"
    },
    {
        id: 2,
        nombre: "Disney+ Premium",
        descripcion: "Cuenta 1 mes - 4 pantallas",
        precio: 120,
        imagen: "https://via.placeholder.com/300x200/0056A3/FFFFFF?text=Disney+"
    },
    {
        id: 3,
        nombre: "Spotify Premium",
        descripcion: "Cuenta 1 mes - Individual",
        precio: 80,
        imagen: "https://via.placeholder.com/300x200/1DB954/FFFFFF?text=Spotify"
    },
    {
        id: 4,
        nombre: "HBO Max",
        descripcion: "Cuenta 1 mes - 3 pantallas",
        precio: 130,
        imagen: "https://via.placeholder.com/300x200/9B59B6/FFFFFF?text=HBO"
    },
    {
        id: 5,
        nombre: "Crunchyroll Premium",
        descripcion: "Cuenta 1 mes - Sin anuncios",
        precio: 70,
        imagen: "https://via.placeholder.com/300x200/F47521/FFFFFF?text=Crunchyroll"
    },
    {
        id: 6,
        nombre: "YouTube Premium",
        descripcion: "Cuenta 1 mes - Sin anuncios",
        precio: 100,
        imagen: "https://via.placeholder.com/300x200/FF0000/FFFFFF?text=YouTube"
    }
];

const combos = [];
let carrito = [];
let cuentasPago = {};
let comprobantePreviewUrl = null;
let seguimientoPedidoTimer = null;
let busquedaCatalogo = "";
let catalogoListo = false;
let vistaCatalogo = "productos";
const distributorStorePathId = window.location.pathname.match(/^\/tienda\/([A-Za-z0-9_-]+)\/?$/)?.[1] || null;
const isDistributorStorePage = ["/cliente-distribuidor.html", "/cliente-distribuidor"].includes(window.location.pathname);
const distributorStoreQueryId = isDistributorStorePage
    ? new URLSearchParams(window.location.search).get("id")
    : null;
const distributorStoreId = distributorStorePathId ||
    (distributorStoreQueryId && /^[A-Za-z0-9_-]+$/.test(distributorStoreQueryId) ? distributorStoreQueryId : null);
const orderResponsible = distributorStoreId ? "distribuidor" : "administrador";
const carritoStorageKey = distributorStoreId ? `tienda-carrito-${distributorStoreId}` : "tienda-carrito";
const brandingCacheKey = distributorStoreId
    ? `tienda-branding-${distributorStoreId}`
    : "tienda-branding";
let distributorStoreDataPromise = null;
const comprobanteInput = document.getElementById("comprobante-pago");
const comprobantePreview = document.getElementById("comprobante-preview");

if (distributorStoreId) {
    document.getElementById("distributor-login-link")?.setAttribute("hidden", "");
    document.querySelector(".btn-admin")?.setAttribute("hidden", "");
    document.getElementById("distributor-welcome")?.setAttribute("hidden", "");
}

function readCachedBranding() {
    try {
        const raw = localStorage.getItem(brandingCacheKey);
        if (!raw) return null;
        const parsed = JSON.parse(raw);
        return parsed && typeof parsed === "object" ? parsed : null;
    } catch {
        return null;
    }
}

function cacheBranding(branding) {
    try {
        localStorage.setItem(brandingCacheKey, JSON.stringify({
            name: String(branding?.name || ""),
            logo: String(branding?.logo || ""),
            favicon: String(branding?.favicon || "")
        }));
    } catch {
        // El almacenamiento local no está disponible.
    }
}

function revealStoreBrand() {
    document.querySelector(".store-brand")?.classList.add("branding-ready");
}

async function loadDistributorStoreData() {
    if (!distributorStoreDataPromise) {
        distributorStoreDataPromise = (async () => {
            const response = await fetch(`/api/store/${encodeURIComponent(distributorStoreId)}`);
            const data = await response.json();
            if (!response.ok) throw new Error(data.error || "No se pudo cargar la tienda del distribuidor.");
            if (!Array.isArray(data.products) || !data.paymentAccounts || typeof data.paymentAccounts !== "object") {
                throw new Error("La tienda del distribuidor devolvió datos incompletos.");
            }
            applyStoreBranding(data.branding || { name: data.name, logo: "", favicon: "" });
            const whatsappNumber = String(data.paymentAccounts.whatsapp || "").trim();
            if (/^[0-9]{8,15}$/.test(whatsappNumber)) {
                document.querySelector(".btn-whatsapp").href = `https://wa.me/${whatsappNumber}`;
                document.querySelector(".btn-whatsapp").hidden = false;
            }
            return data;
        })();
    }
    return distributorStoreDataPromise;
}

function applyStoreBranding(branding) {
    const name = String(branding.name || "").trim();
    if (name) {
        document.getElementById("store-brand-name").textContent = name;
        document.title = name;
        document.querySelectorAll(".store-name-text").forEach(el => { el.textContent = name; });
    }

    const faviconLink = document.getElementById("page-favicon");
    if (faviconLink) {
        const faviconPath = String(branding.favicon || "");
        faviconLink.href = /^\/uploads\/[A-Za-z0-9_-]+\.(?:jpg|jpeg|png|webp)$/i.test(faviconPath)
            ? faviconPath
            : "data:,";
    }

    const mark = document.querySelector(".store-brand-mark");
    const logo = document.getElementById("store-brand-logo");
    const logoPath = String(branding.logo || "");
    cacheBranding(branding);
    revealStoreBrand();
    if (!/^\/uploads\/[A-Za-z0-9_-]+\.(?:jpg|jpeg|png|webp)$/i.test(logoPath)) {
        logo.removeAttribute("src");
        logo.hidden = true;
        mark.hidden = false;
        return;
    }

    logo.onerror = () => {
        logo.removeAttribute("src");
        logo.hidden = true;
        mark.hidden = false;
    };
    logo.src = logoPath;
    logo.hidden = false;
    mark.hidden = true;
}

async function loadMainStoreBranding() {
    try {
        const response = await fetch("/api/store-branding", { cache: "no-store" });
        const branding = await response.json();
        if (!response.ok) throw new Error(branding.error || "No se pudo cargar la identidad de la tienda.");
        applyStoreBranding(branding);
    } catch (error) {
        console.error(error);
        revealStoreBrand();
    }
}

function limpiarVistaPreviaComprobante() {
    if (comprobantePreviewUrl) {
        URL.revokeObjectURL(comprobantePreviewUrl);
        comprobantePreviewUrl = null;
    }
    comprobantePreview.removeAttribute("src");
    comprobantePreview.hidden = true;
}

function cargarCarrito() {
    try {
        const guardado = JSON.parse(localStorage.getItem(carritoStorageKey));
        if (Array.isArray(guardado)) carrito = guardado;
    } catch {
        carrito = [];
    }
}

function guardarCarrito() {
    localStorage.setItem(carritoStorageKey, JSON.stringify(carrito));
}

async function initializeDistributorAccess() {
    if (distributorStoreId) return;
    const loginLink = document.getElementById("distributor-login-link");
    const welcome = document.getElementById("distributor-welcome");
    if (!loginLink || !welcome) return;
    try {
        const response = await fetch("/api/distributor/session", { credentials: "same-origin" });
        if (!response.ok) throw new Error("No se pudo consultar la sesión de distribuidor.");
        const session = await response.json();
        if (!session.authenticated) return;
        loginLink.hidden = true;
        welcome.textContent = `Distribuidor: ${session.name}`;
        welcome.hidden = false;
    } catch (error) {
        console.error(error);
    }
}

function mostrarSeguimientoPedido(pedido) {
    document.getElementById("tracking-id").textContent = `Número de pedido: ${pedido.id}`;
    document.getElementById("tracking-status").textContent = `Pedido recibido. Esperando la respuesta del ${orderResponsible}...`;
    document.getElementById("tracking-warning").hidden = true;
    document.getElementById("btn-cerrar-seguimiento").hidden = true;
    document.getElementById("delivery-response").hidden = true;
    document.getElementById("modal-estado-pedido").classList.remove("oculto");
    iniciarSeguimientoPedido(pedido);
}

async function consultarEstadoPedido(pedido) {
    try {
        const response = await fetch(`/api/orders/${encodeURIComponent(pedido.id)}/status`, {
            headers: { Authorization: `Bearer ${pedido.token}` },
            cache: "no-store"
        });
        const data = await response.json();
        if (!response.ok) throw new Error(data.error || "No se pudo consultar el pedido.");

        if (data.status === "delivered") {
            document.getElementById("tracking-status").textContent =
                `El ${orderResponsible} entregó tu pedido. Los datos están disponibles aquí abajo.`;
            document.getElementById("tracking-warning").hidden = false;
            document.getElementById("btn-cerrar-seguimiento").hidden = false;
            document.getElementById("delivery-text").textContent = data.deliveryText;
            document.getElementById("delivery-response").hidden = false;
            if (seguimientoPedidoTimer) {
                clearInterval(seguimientoPedidoTimer);
                seguimientoPedidoTimer = null;
            }
        } else {
            document.getElementById("tracking-status").textContent =
                `Pedido recibido. Esperando la entrega del ${orderResponsible}.`;
            document.getElementById("tracking-warning").hidden = true;
            document.getElementById("btn-cerrar-seguimiento").hidden = true;
        }
    } catch (error) {
        document.getElementById("tracking-status").textContent = `${error.message} Volveremos a intentar automáticamente.`;
    }
}

function iniciarSeguimientoPedido(pedido) {
    if (seguimientoPedidoTimer) clearInterval(seguimientoPedidoTimer);
    consultarEstadoPedido(pedido);
    seguimientoPedidoTimer = setInterval(() => consultarEstadoPedido(pedido), 5000);
}

// 🎨 Renderizar productos
async function renderProductos() {
    if (window.MonedaListo) await window.MonedaListo;
    const contenedor = document.getElementById('productos');
    const estado = document.getElementById('products-status');
    estado.textContent = "Cargando productos...";
    try {
        let productosRemotos;
        let combosRemotos;
        if (distributorStoreId) {
            const storeData = await loadDistributorStoreData();
            productosRemotos = storeData.products;
            combosRemotos = storeData.combos || [];
        } else {
            const response = await fetch('/api/products', { credentials: 'same-origin' });
            if (!response.ok) throw new Error("No se pudieron cargar los productos.");
            productosRemotos = await response.json();
            try {
                const combosResponse = await fetch('/api/combos', { credentials: 'same-origin' });
                combosRemotos = combosResponse.ok ? await combosResponse.json() : [];
            } catch {
                combosRemotos = [];
            }
        }
        combos.splice(0, combos.length, ...(Array.isArray(combosRemotos) ? combosRemotos : []));
        if (!Array.isArray(productosRemotos) || productosRemotos.length === 0) {
            productos.splice(0, productos.length);
            catalogoListo = true;
            pintarProductos(contenedor);
            return;
        }
        productos.splice(0, productos.length, ...productosRemotos);
        catalogoListo = true;
        pintarProductos(contenedor);
    } catch (error) {
        estado.textContent = error.message;
        if (distributorStoreId) {
            productos.splice(0, productos.length);
            combos.splice(0, combos.length);
            contenedor.replaceChildren();
            catalogoListo = false;
        } else {
            catalogoListo = true;
            pintarProductos(contenedor);
        }
    }
}

function normalizarTextoBusqueda(value) {
    return String(value || "")
        .normalize("NFD")
        .replace(/[\u0300-\u036f]/g, "")
        .toLowerCase();
}

function crearEstrellasProducto(compras) {
    const cantidad = Math.max(0, Math.trunc(Number(compras) || 0));
    const estrellasLlenas = Math.min(5, cantidad);
    const rating = document.createElement("div");
    rating.className = "producto-rating";
    rating.setAttribute("aria-label", cantidad === 0
        ? "Sin compras todavía"
        : `Valoración: ${estrellasLlenas} de 5 estrellas (${cantidad} ${cantidad === 1 ? "compra" : "compras"})`);
    rating.title = cantidad === 0
        ? "Sin compras todavía"
        : `${cantidad} ${cantidad === 1 ? "compra" : "compras"}`;
    const llenas = document.createElement("span");
    llenas.className = "estrellas-llenas";
    llenas.textContent = "★".repeat(estrellasLlenas);
    const vacias = document.createElement("span");
    vacias.className = "estrellas-vacias";
    vacias.textContent = "★".repeat(5 - estrellasLlenas);
    rating.append(llenas, vacias);
    return rating;
}

function pintarProductos(contenedor) {
    const termino = normalizarTextoBusqueda(busquedaCatalogo);
    const mostrarCombos = vistaCatalogo === "combos";
    const productosFiltrados = productos
        .filter(producto =>
            normalizarTextoBusqueda(`${producto.nombre} ${producto.descripcion || ""}`).includes(termino)
        )
        .sort((left, right) =>
            String(left.nombre || "").localeCompare(String(right.nombre || ""), "es", { sensitivity: "base" })
        );
    const combosFiltrados = combos
        .filter(combo =>
            normalizarTextoBusqueda(`${combo.nombre} ${combo.descripcion || ""}`).includes(termino)
        )
        .sort((left, right) =>
            String(left.nombre || "").localeCompare(String(right.nombre || ""), "es", { sensitivity: "base" })
        );
    const estado = document.getElementById("products-status");
    const listaProductos = mostrarCombos ? [] : productosFiltrados;
    const listaCombos = mostrarCombos ? combosFiltrados : [];
    if (listaProductos.length === 0 && listaCombos.length === 0) {
        contenedor.replaceChildren();
        if (termino) {
            estado.textContent = mostrarCombos
                ? `No se encontraron combos para «${busquedaCatalogo}».`
                : `No se encontraron productos para «${busquedaCatalogo}».`;
        } else {
            estado.textContent = mostrarCombos
                ? "Aún no hay combos disponibles."
                : "Aún no hay productos disponibles.";
        }
        return;
    }

    estado.textContent = "";
    contenedor.replaceChildren(...listaCombos.map(combo => {
        const agotado = Boolean(combo.agotado);
        const card = document.createElement("article");
        card.className = agotado ? "producto combo agotado" : "producto combo";
        const image = document.createElement("img");
        image.src = combo.imagen;
        image.alt = combo.nombre;
        image.loading = "lazy";
        image.addEventListener("error", () => {
            image.src = "https://placehold.co/300x200/667eea/FFFFFF?text=Combo";
        }, { once: true });

        const info = document.createElement("div");
        info.className = "producto-info";
        const brand = document.createElement("span");
        brand.className = "producto-marca";
        brand.textContent = "COMBO";
        const name = document.createElement("h3");
        name.className = "producto-nombre";
        name.textContent = combo.nombre;
        name.title = combo.nombre;
        const rating = crearEstrellasProducto(combo.compras);
        const price = document.createElement("div");
        price.className = "precio";
        price.textContent = formatearPrecioMoneda(combo.precio);
        const addButton = document.createElement("button");
        addButton.className = "btn-agregar";
        addButton.type = "button";
        if (agotado) {
            addButton.disabled = true;
            addButton.textContent = "Combo agotado";
        } else {
            addButton.textContent = "Comprar";
            addButton.addEventListener("click", () => agregarCarrito(combo.id, true));
        }
        info.append(brand, name, rating, price, addButton);
        card.append(image, info);
        if (agotado) {
            const badge = document.createElement("span");
            badge.className = "producto-agotado-badge";
            badge.textContent = "Agotado";
            card.append(badge);
        }
        return card;
    }), ...listaProductos.map(producto => {
        const agotado = Boolean(producto.agotado);
        const card = document.createElement("article");
        card.className = agotado ? "producto agotado" : "producto";
        const image = document.createElement("img");
        image.src = producto.imagen;
        image.alt = producto.nombre;
        image.loading = "lazy";
        image.addEventListener("error", () => {
            image.src = "https://placehold.co/300x200/667eea/FFFFFF?text=Producto";
        }, { once: true });

        const info = document.createElement("div");
        info.className = "producto-info";
        const brand = document.createElement("span");
        brand.className = "producto-marca";
        brand.textContent = "CUENTA STREAMING";
        const name = document.createElement("h3");
        name.className = "producto-nombre";
        name.textContent = producto.nombre;
        name.title = producto.nombre;
        const rating = crearEstrellasProducto(producto.compras);
        const price = document.createElement("div");
        price.className = "precio";
        price.textContent = formatearPrecioMoneda(producto.precio);
        const addButton = document.createElement("button");
        addButton.className = "btn-agregar";
        addButton.type = "button";
        if (agotado) {
            addButton.disabled = true;
            addButton.textContent = "Producto agotado";
        } else {
            addButton.textContent = "Comprar";
            addButton.addEventListener("click", () => agregarCarrito(producto.id, false));
        }
        info.append(brand, name, rating, price, addButton);
        card.append(image, info);
        if (agotado) {
            const badge = document.createElement("span");
            badge.className = "producto-agotado-badge";
            badge.textContent = "Agotado";
            card.append(badge);
        }
        return card;
    }));
}

// 🛒 Agregar al carrito
function agregarCarrito(id, esCombo = false) {
    const producto = esCombo
        ? combos.find(c => String(c.id) === String(id))
        : productos.find(p => String(p.id) === String(id));
    if (!producto) return;
    const etiqueta = esCombo ? "combo" : "producto";
    if (producto.agotado) {
        alert(`⚠️ ${producto.nombre} está agotado en este momento.`);
        return;
    }
    const existente = carrito.find(item =>
        String(item.id) === String(id) && Boolean(item.tipo === "combo") === esCombo
    );
    
    if (existente) {
        existente.cantidad++;
    } else {
        const nuevo = { ...producto, cantidad: 1 };
        if (esCombo) nuevo.tipo = "combo";
        carrito.push(nuevo);
    }
    
    actualizarCarrito();
    guardarCarrito();
    alert(`✅ ${producto.nombre} (${etiqueta}) agregado al carrito`);
}

// 🗑️ Eliminar del carrito
function eliminarDelCarrito(id, esCombo = false) {
    carrito = carrito.filter(item =>
        !(String(item.id) === String(id) && Boolean(item.tipo === "combo") === esCombo)
    );
    actualizarCarrito();
    guardarCarrito();
    renderCarrito();
}

// 🔄 Actualizar contador
function actualizarCarrito() {
    const total = carrito.reduce((sum, item) => sum + item.cantidad, 0);
    document.getElementById('contador-carrito').textContent = total;
}

// 📋 Renderizar carrito
function renderCarrito() {
    const lista = document.getElementById('lista-carrito');
    const empty = carrito.length === 0;
    document.getElementById("order-form").hidden = empty;
    document.getElementById("cart-empty-message").hidden = !empty;
    
    if (empty) {
        lista.replaceChildren();
        document.getElementById('total-compra').textContent = formatearPrecioMoneda(0);
        return;
    }
    
    lista.replaceChildren(...carrito.map(item => {
        const esCombo = item.tipo === "combo";
        const productoActual = esCombo
            ? combos.find(c => String(c.id) === String(item.id))
            : productos.find(p => String(p.id) === String(item.id));
        const agotado = Boolean(productoActual?.agotado ?? item.agotado);
        const row = document.createElement("div");
        row.className = agotado ? "item-carrito agotado" : "item-carrito";

        const details = document.createElement("div");
        const name = document.createElement("strong");
        const etiqueta = esCombo ? " (combo)" : "";
        name.textContent = agotado ? `${item.nombre}${etiqueta} (agotado)` : `${item.nombre}${etiqueta}`;
        const price = document.createElement("small");
        price.textContent = `${formatearPrecioMoneda(item.precio)} x ${item.cantidad}`;
        details.append(name, document.createElement("br"), price);

        const actions = document.createElement("div");
        const subtotal = document.createElement("strong");
        subtotal.textContent = formatearPrecioMoneda(item.precio * item.cantidad);
        const removeButton = document.createElement("button");
        removeButton.type = "button";
        removeButton.textContent = "🗑️";
        removeButton.addEventListener("click", () => eliminarDelCarrito(item.id, esCombo));
        actions.append(subtotal, removeButton);

        row.append(details, actions);
        return row;
    }));
    
    const total = carrito.reduce((sum, item) => sum + (item.precio * item.cantidad), 0);
    document.getElementById('total-compra').textContent = formatearPrecioMoneda(total);
}

const metodosPago = [
    { id: "nequi", nombre: "Nequi", logoClass: "payment-logo-nequi" },
    { id: "daviplata", nombre: "Daviplata", logoClass: "payment-logo-daviplata" },
    { id: "breb", nombre: "Bre-B", logoClass: "payment-logo-breb" }
];

function normalizarNombreMetodoPago(value) {
    return String(value || "")
        .normalize("NFD")
        .replace(/[\u0300-\u036f]/g, "")
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, " ")
        .trim();
}

function deduplicarMetodosPago(metodos) {
    const porNombre = new Map();
    metodos.forEach(metodo => {
        const clave = normalizarNombreMetodoPago(metodo?.nombre) || String(metodo?.id || "");
        if (!clave) return;
        const existente = porNombre.get(clave);
        if (!existente) {
            porNombre.set(clave, metodo);
            return;
        }
        const nuevoTieneCuenta = Boolean(String(metodo?.cuenta || "").trim());
        const existenteTieneCuenta = Boolean(String(existente?.cuenta || "").trim());
        if (!existenteTieneCuenta && nuevoTieneCuenta) {
            porNombre.set(clave, metodo);
            return;
        }
        if (existenteTieneCuenta === nuevoTieneCuenta && existente.logoClass && !metodo.logoClass) {
            porNombre.set(clave, { ...metodo, logoClass: existente.logoClass, color: existente.color });
        }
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
    return deduplicarMetodosPago([
        ...metodosPago.map(metodo => ({
            ...metodo,
            nombre: String(cuentasPago[`${metodo.id}Nombre`] || metodo.nombre).trim() || metodo.nombre,
            cuenta: cuentasPago[metodo.id]
        })),
        ...(Array.isArray(cuentasPago.metodosAdicionales) ? cuentasPago.metodosAdicionales.map(metodo => ({
            id: metodo.id,
            nombre: metodo.nombre,
            cuenta: metodo.cuenta,
            color: metodo.color,
            logoClass: "payment-logo-extra"
        })) : [])
    ]);
}

function renderCuentasPagoModal() {
    const lista = document.getElementById("cuentas-pago-list");
    if (!lista) return;
    lista.replaceChildren();
    const disponibles = obtenerMetodosPagoDisponibles()
        .filter(metodo => String(metodo.cuenta || "").trim());
    if (disponibles.length === 0) {
        const aviso = document.createElement("p");
        aviso.className = "cuentas-pago-hint";
        aviso.textContent = "Aún no hay Medios de pago configuradas.";
        lista.append(aviso);
        return;
    }
    disponibles.forEach(metodo => {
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

        item.append(logo, info);
        lista.append(item);
    });
}

async function cargarCuentasPago() {
    const contenedor = document.getElementById("metodos-pago");
    contenedor.replaceChildren(document.createTextNode("Cargando Medios de pago..."));
    try {
        let data;
        if (distributorStoreId) {
            data = (await loadDistributorStoreData()).paymentAccounts;
        } else {
            const response = await fetch("/api/payment-accounts");
            data = await response.json();
            if (!response.ok) throw new Error(data.error || "No se pudieron cargar las Medios de pago.");
        }
        cuentasPago = data;
        const whatsappNumber = String(cuentasPago.whatsapp || "").trim();
        if (/^[0-9]{8,15}$/.test(whatsappNumber)) {
            document.querySelector(".btn-whatsapp").href = `https://wa.me/${whatsappNumber}`;
        }
        contenedor.replaceChildren();

        const metodosPagoDisponibles = obtenerMetodosPagoDisponibles();
        renderCuentasPagoModal();

        metodosPagoDisponibles.forEach(metodo => {
            const cuenta = String(metodo.cuenta || "").trim();
            const tieneCuenta = Boolean(cuenta);
            const nombreMetodo = metodo.nombre;
            const label = document.createElement("label");
            label.className = `metodo-pago${tieneCuenta ? "" : " metodo-pago-inactivo"}`;

            const radio = document.createElement("input");
            radio.type = "radio";
            radio.name = "metodo-pago";
            radio.value = metodo.id;
            radio.required = true;
            radio.disabled = !tieneCuenta;
            if (tieneCuenta && !contenedor.querySelector('input[name="metodo-pago"]:checked')) radio.checked = true;

            const logo = document.createElement("span");
            logo.className = `payment-logo ${metodo.logoClass}`;
            logo.textContent = nombreMetodo;
            logo.setAttribute("aria-hidden", "true");
            aplicarColorMetodoPago(logo, metodo.color);

            const info = document.createElement("span");
            info.className = "metodo-pago-info";
            const nombre = document.createElement("strong");
            nombre.textContent = nombreMetodo;
            const numero = document.createElement("span");
            numero.textContent = cuenta;
            info.append(nombre, numero);
            label.append(radio, logo, info);
            contenedor.append(label);
        });

        if (!metodosPagoDisponibles.some(metodo => String(metodo.cuenta || "").trim())) {
            const aviso = document.createElement("p");
            aviso.className = "payment-setup-notice";
            aviso.textContent = distributorStoreId
                ? "El distribuidor aún no ha configurado las Medios de pago."
                : "El administrador aún no ha configurado las Medios de pago.";
            contenedor.append(aviso);
        }
    } catch (error) {
        contenedor.replaceChildren();
        const aviso = document.createElement("p");
        aviso.className = "payment-setup-notice";
        aviso.textContent = error.message;
        contenedor.append(aviso);
    }
}

async function enviarPedido(event) {
    event.preventDefault();
    const estado = document.getElementById("order-status");
    const boton = document.getElementById("btn-confirmar-pedido");
    const metodoPago = document.querySelector('input[name="metodo-pago"]:checked');

    if (carrito.length === 0) {
        estado.textContent = "Tu carrito está vacío.";
        return;
    }
    const agotadosEnCarrito = carrito.filter(item => {
        const esCombo = item.tipo === "combo";
        const actual = esCombo
            ? combos.find(c => String(c.id) === String(item.id))
            : productos.find(p => String(p.id) === String(item.id));
        return Boolean(actual?.agotado ?? item.agotado);
    });
    if (agotadosEnCarrito.length > 0) {
        estado.textContent = `Quita del carrito los productos agotados: ${agotadosEnCarrito.map(item => item.nombre).join(", ")}.`;
        return;
    }
    if (!metodoPago) {
        estado.textContent = "Selecciona un método de pago configurado.";
        return;
    }
    if (!comprobanteInput.files[0]) {
        estado.textContent = "Adjunta la imagen del comprobante de pago.";
        comprobanteInput.focus();
        return;
    }

    boton.disabled = true;
    estado.textContent = "Registrando tu pedido...";
    try {
        const formData = new FormData();
        formData.append("nombre", document.getElementById("nombre-cliente").value.trim());
        formData.append("email", document.getElementById("email-cliente").value.trim());
        formData.append("metodoPago", metodoPago.value);
        formData.append("productos", JSON.stringify(carrito.map(item => ({
            id: item.id,
            cantidad: item.cantidad,
            ...(item.tipo === "combo" ? { tipo: "combo" } : {})
        }))));
        formData.append("comprobante", comprobanteInput.files[0]);
        const orderUrl = distributorStoreId
            ? `/api/store/${encodeURIComponent(distributorStoreId)}/orders`
            : "/api/orders";
        const response = await fetch(orderUrl, {
            method: "POST",
            body: formData
        });
        const data = await response.json();
        if (!response.ok) throw new Error(data.error || "No se pudo registrar el pedido.");

        carrito = [];
        guardarCarrito();
        actualizarCarrito();
        renderCarrito();
        document.getElementById("order-form").reset();
        limpiarVistaPreviaComprobante();
        await cargarCuentasPago();
        document.getElementById("modal-carrito").classList.add("oculto");
        mostrarSeguimientoPedido({
            id: data.id,
            token: data.trackingToken
        });
    } catch (error) {
        estado.textContent = error.message;
    } finally {
        boton.disabled = false;
    }
}

comprobanteInput.addEventListener("change", () => {
    const file = comprobanteInput.files[0];
    limpiarVistaPreviaComprobante();
    if (!file) return;

    if (!["image/jpeg", "image/png", "image/webp"].includes(file.type)) {
        comprobanteInput.value = "";
        document.getElementById("order-status").textContent = "Selecciona un comprobante JPG, PNG o WebP.";
        return;
    }
    if (file.size > 5 * 1024 * 1024) {
        comprobanteInput.value = "";
        document.getElementById("order-status").textContent = "El comprobante no puede superar 5 MB.";
        return;
    }

    comprobantePreviewUrl = URL.createObjectURL(file);
    comprobantePreview.src = comprobantePreviewUrl;
    comprobantePreview.hidden = false;
    document.getElementById("order-status").textContent = "";
});

// 🎯 Event Listeners
document.getElementById('btn-carrito').addEventListener('click', () => {
    renderCarrito();
    document.getElementById("order-status").textContent = "";
    if (carrito.length > 0) cargarCuentasPago();
    document.getElementById('modal-carrito').classList.remove('oculto');
});

document.getElementById('btn-cerrar').addEventListener('click', () => {
    document.getElementById('modal-carrito').classList.add('oculto');
});

document.getElementById("btn-cerrar-seguimiento").addEventListener("click", () => {
    document.getElementById("modal-estado-pedido").classList.add("oculto");
});

document.getElementById('modal-carrito').addEventListener('click', event => {
    if (event.target.id === 'modal-carrito') {
        event.currentTarget.classList.add('oculto');
    }
});

document.getElementById("modal-estado-pedido").addEventListener("click", event => {
    if (event.target.id === "modal-estado-pedido") event.currentTarget.classList.add("oculto");
});

document.addEventListener('keydown', event => {
    if (event.key === 'Escape') {
        document.getElementById('modal-carrito').classList.add('oculto');
        const cerrarSeguimiento = document.getElementById("btn-cerrar-seguimiento");
        if (cerrarSeguimiento && !cerrarSeguimiento.hidden) {
            document.getElementById("modal-estado-pedido").classList.add("oculto");
        }
        document.getElementById("modal-cuentas-pago").classList.add("oculto");
    }
});

document.getElementById("btn-cuentas-pago").addEventListener("click", () => {
    renderCuentasPagoModal();
    document.getElementById("modal-cuentas-pago").classList.remove("oculto");
});

document.getElementById("btn-cerrar-cuentas-pago").addEventListener("click", () => {
    document.getElementById("modal-cuentas-pago").classList.add("oculto");
});

document.getElementById("modal-cuentas-pago").addEventListener("click", event => {
    if (event.target === event.currentTarget) event.currentTarget.classList.add("oculto");
});

document.getElementById("order-form").addEventListener("submit", enviarPedido);

document.getElementById("catalog-search").addEventListener("input", event => {
    busquedaCatalogo = event.target.value.trim();
    if (catalogoListo) pintarProductos(document.getElementById("productos"));
});

function setVistaCatalogo(vista) {
    vistaCatalogo = vista === "combos" ? "combos" : "productos";
    const esCombos = vistaCatalogo === "combos";
    document.getElementById("store-tab-productos")?.classList.toggle("is-active", !esCombos);
    document.getElementById("store-tab-productos")?.setAttribute("aria-pressed", String(!esCombos));
    document.getElementById("store-tab-combos")?.classList.toggle("is-active", esCombos);
    document.getElementById("store-tab-combos")?.setAttribute("aria-pressed", String(esCombos));
    const buscador = document.querySelector(".catalog-search input");
    if (buscador) {
        buscador.placeholder = esCombos ? "Buscar combos..." : "Buscar en el catálogo...";
        buscador.setAttribute("aria-label", esCombos ? "Buscar combos en el catálogo" : "Buscar productos en el catálogo");
    }
    if (catalogoListo) pintarProductos(document.getElementById("productos"));
}

document.getElementById("store-tab-productos").addEventListener("click", () => setVistaCatalogo("productos"));
document.getElementById("store-tab-combos").addEventListener("click", () => setVistaCatalogo("combos"));

document.getElementById("btn-ver-todos")?.addEventListener("click", () => {
    busquedaCatalogo = "";
    const buscador = document.querySelector(".catalog-search input");
    if (buscador) buscador.value = "";
    setVistaCatalogo("productos");
    document.getElementById("catalogo")?.scrollIntoView({ behavior: "smooth", block: "start" });
});

/* Botón VER CATÁLOGO: muestra/oculta el catálogo */
const btnVerCatalogo = document.getElementById("btn-ver-catalogo");
const catalogoContenido = document.getElementById("catalogo-contenido");
if (btnVerCatalogo && catalogoContenido) {
    btnVerCatalogo.addEventListener("click", () => {
        const mostrar = catalogoContenido.hidden;
        catalogoContenido.hidden = !mostrar;
        btnVerCatalogo.textContent = mostrar ? "OCULTAR CATÁLOGO" : "VER CATÁLOGO";
        if (mostrar) {
            catalogoContenido.scrollIntoView({ behavior: "smooth", block: "start" });
        }
    });
}

cargarCarrito();
actualizarCarrito();

const cachedStoreBranding = readCachedBranding();
if (cachedStoreBranding) applyStoreBranding(cachedStoreBranding);
setTimeout(revealStoreBrand, 2500);

function registrarVisitaPagina() {
    const storageKey = distributorStoreId ? `visita-registrada-${distributorStoreId}` : "visita-registrada";
    try {
        const ultima = Number(sessionStorage.getItem(storageKey) || 0);
        if (ultima && Date.now() - ultima < 30 * 60 * 1000) return;
        sessionStorage.setItem(storageKey, String(Date.now()));
    } catch {
        // Sin almacenamiento de sesión: se registra igual la visita.
    }
    fetch("/api/visits", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ store: distributorStoreId || "main" })
    }).catch(() => {});
}

// 🚀 Inicializar
renderProductos();
cargarCuentasPago();
initializeDistributorAccess();
registrarVisitaPagina();
if (!distributorStoreId) loadMainStoreBranding();

// 💱 Cambio de moneda sin recargar la página: se repintan los precios
window.addEventListener("moneda-cambio", () => {
    try {
        if (catalogoListo) pintarProductos(document.getElementById("productos"));
        renderCarrito();
    } catch {
        // Si algún elemento no está disponible, la página sigue funcionando.
    }
});