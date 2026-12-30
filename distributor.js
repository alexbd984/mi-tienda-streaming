const elemento = id => document.getElementById(id);
const loginPanel = elemento("distributor-login-panel");
const loginForm = elemento("login-form");
const dashboard = elemento("distributor-dashboard");
const productForm = elemento("distributor-product-form");
const productList = elemento("distributor-products");
const imageInput = elemento("product-image");
const imagePreview = elemento("image-preview");
const ordersList = elemento("distributor-orders-list");
const orderDetailsDialog = elemento("order-details-dialog");
const orderDetailsContent = elemento("order-details-content");

let editingProductId = null;
let editingProductImage = "";
let cachedProducts = [];
let busquedaCatalogo = "";
let busquedaCombos = "";
let cachedCombos = [];
let editingComboId = null;
let editingComboImage = "";
let comboPreviewObjectUrl = null;
let ordersRefreshTimer = null;
let knownOrderIds = null;
let ordersView = "pending";
let cachedOrders = [];
let previewObjectUrl = null;
let storeBrandingPreviewUrl = null;
let savedStoreLogo = "";
let storeFaviconPreviewUrl = null;
let savedStoreFavicon = "";
let savedStoreHeroImages = ["", "", "", ""];
let distributorHeroPreviewUrls = ["", "", "", ""];
const distributorHeroSlots = [1, 2, 3, 4];
let distributorDashboardActive = false;
const maxAdditionalPaymentMethods = 10;
const fixedPaymentMethods = [
    { id: "nequi", nameInputId: "account-nequi-name", accountInputId: "account-nequi" },
    { id: "daviplata", nameInputId: "account-daviplata-name", accountInputId: "account-daviplata" },
    { id: "breb", nameInputId: "account-breb-name", accountInputId: "account-breb" }
];

const defaultDeliveryText = "Por favor, no modifiques los perfiles ni la contraseña de la cuenta para evitar bloqueos.";
const trashIconSvg = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 6h18M8 6V3h8v3m-9 0 1 15h8l1-15M10 10v7m4-7v7"/></svg>';
const pencilIconSvg = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 20h4l11-11a2.828 2.828 0 0 0-4-4L4 16v4Zm9.5-13.5 4 4M3 21h18"/></svg>';

function expireDistributorSession(message) {
    if (ordersRefreshTimer) {
        clearInterval(ordersRefreshTimer);
        ordersRefreshTimer = null;
    }
    if (orderDetailsDialog.open) orderDetailsDialog.close();
    showLogin(message);
}

async function request(url, options = {}) {
    const response = await fetch(url, {
        credentials: "same-origin",
        ...options
    });
    let data = {};
    try {
        data = await response.json();
    } catch {
        data = {};
    }
    if (response.status === 401 && !url.startsWith("/api/distributor/login")) {
        expireDistributorSession(data.error || "Tu sesión expiró. Inicia sesión nuevamente.");
    }
    if (!response.ok) throw new Error(data.error || "No se pudo completar la solicitud.");
    return data;
}

function crearElemento(tag, className = "", text = "") {
    const node = document.createElement(tag);
    if (className) node.className = className;
    node.textContent = text;
    return node;
}

function formatPrice(value) {
    return new Intl.NumberFormat("es-CO", {
        style: "currency",
        currency: "COP",
        maximumFractionDigits: 0
    }).format(value);
}

function calcularGananciaPedido(order) {
    if (!order || !Array.isArray(order.productos)) return 0;
    return order.productos.reduce((total, item) => {
        const costo = Number(item?.precioAdmin);
        if (!Number.isFinite(costo) || costo < 0) return total;
        const cantidad = Number(item?.cantidad) || 0;
        return total + ((Number(item?.precio) || 0) - costo) * cantidad;
    }, 0);
}

function showLogin(message = "") {
    distributorDashboardActive = false;
    loginPanel.hidden = false;
    dashboard.hidden = true;
    elemento("distributor-nav").hidden = true;
    elemento("login-status").textContent = message;
}

function applyDistributorPageFavicon(faviconPath) {
    const link = elemento("page-favicon");
    if (!link) return;
    const path = String(faviconPath || "");
    link.href = /^\/uploads\/[A-Za-z0-9_-]+\.(?:jpg|jpeg|png|webp)$/i.test(path) ? path : "data:,";
}

const distributorBrandingCacheKey = "distributor-public-branding";
const distributorStorefrontBrandingCacheKey = "distributor-storefront-branding";

function readCachedBrandingValue(cacheKey) {
    try {
        const raw = localStorage.getItem(cacheKey);
        if (!raw) return null;
        const parsed = JSON.parse(raw);
        return parsed && typeof parsed === "object" ? parsed : null;
    } catch {
        return null;
    }
}

function cacheDistributorBranding(branding, cacheKey = distributorBrandingCacheKey) {
    try {
        localStorage.setItem(cacheKey, JSON.stringify({
            name: String(branding?.name || ""),
            logo: String(branding?.logo || ""),
            favicon: String(branding?.favicon || ""),
            heroImages: Array.isArray(branding?.heroImages)
                ? branding.heroImages.slice(0, 4).map(value => String(value || ""))
                : []
        }));
    } catch {
        // El almacenamiento local no está disponible.
    }
}

function revealDistributorBrand() {
    document.querySelector(".distributor-brand")?.classList.add("branding-ready");
}

function applyDistributorBranding(branding, cacheKey = distributorBrandingCacheKey) {
    const name = String(branding.name || "").trim() || "Mi Tienda de Streaming";
    elemento("distributor-brand-name").textContent = name;
    document.title = `${name} | Panel de distribuidores`;
    applyDistributorPageFavicon(branding.favicon);
    cacheDistributorBranding(branding, cacheKey);
    revealDistributorBrand();

    const mark = elemento("distributor-brand-mark");
    const logo = elemento("distributor-brand-logo");
    const logoPath = String(branding.logo || "");
    if (/^\/uploads\/[A-Za-z0-9_-]+\.(?:jpg|jpeg|png|webp)$/i.test(logoPath)) {
        logo.src = logoPath;
        logo.hidden = false;
        mark.hidden = true;
    } else {
        logo.removeAttribute("src");
        logo.hidden = true;
        mark.hidden = false;
    }
}

async function loadPublicDistributorBranding() {
    try {
        const branding = await request("/api/store-branding");
        if (!distributorDashboardActive) applyDistributorBranding(branding);
    } catch (error) {
        console.error(error);
        revealDistributorBrand();
    }
}

async function showDashboard(name, storeKey) {
    distributorDashboardActive = true;
    loginPanel.hidden = true;
    dashboard.hidden = false;
    elemento("distributor-nav").hidden = false;
    elemento("distributor-display-name").textContent = name || "distribuidor";
    const storeUrl = new URL(`/tienda/${encodeURIComponent(storeKey)}`, window.location.origin).href;
    elemento("distributor-store-link").href = storeUrl;
    elemento("distributor-customer-store-url").value = storeUrl;
    await Promise.all([loadProducts(), loadCombos(), loadPaymentAccounts(), loadOrders(), loadStoreBranding()]);
    if (ordersRefreshTimer) clearInterval(ordersRefreshTimer);
    ordersRefreshTimer = setInterval(loadOrders, 15000);
}

function setActiveView(view) {
    document.querySelectorAll("[data-distributor-view]").forEach(button => {
        const active = button.dataset.distributorView === view;
        button.setAttribute("aria-pressed", String(active));
    });
    document.querySelectorAll("[data-distributor-panel]").forEach(panel => {
        panel.hidden = panel.dataset.distributorPanel !== view;
    });
    if (view === "stats") cargarEstadisticas();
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

function normalizarTextoBusqueda(value) {
    return String(value || "")
        .normalize("NFD")
        .replace(/[\u0300-\u036f]/g, "")
        .toLowerCase();
}

function renderProducts(products) {
    const termino = normalizarTextoBusqueda(busquedaCatalogo);
    const ordenados = [...products]
        .filter(product =>
            normalizarTextoBusqueda(`${product?.nombre || ""} ${product?.descripcion || ""}`).includes(termino)
        )
        .sort((left, right) =>
            String(left?.nombre || "").localeCompare(String(right?.nombre || ""), "es", { sensitivity: "base" })
        );
    productList.replaceChildren();
    if (ordenados.length === 0) {
        productList.append(crearElemento("p", "admin-empty", termino
            ? `No se encontraron productos para «${busquedaCatalogo}».`
            : "Aún no hay productos en el catálogo."));
        return;
    }

    ordenados.forEach(product => {
        const agotado = Boolean(product.agotado);
        const card = crearElemento("article", agotado ? "admin-product agotado" : "admin-product");
        const image = document.createElement("img");
        image.src = product.imagen;
        image.alt = `Imagen de ${product.nombre}`;
        image.loading = "lazy";

        const details = crearElemento("div", "admin-product-info");
        const productBrand = crearElemento("span", "producto-marca", product.categoria || "CUENTA STREAMING");
        const productName = crearElemento("h2", "producto-nombre", product.nombre);
        productName.title = product.nombre;
        const productRating = crearEstrellasProducto(product.compras);
        const productPrice = crearElemento("strong", "precio", `$ ${Number(product.precio).toLocaleString("es-MX")}`);
        details.append(productBrand, productName, productRating, productPrice);
        const precioAdmin = Number(product.precioAdmin);
        if (Number.isFinite(precioAdmin) && precioAdmin > 0) {
            details.append(crearElemento(
                "span",
                "product-admin-price",
                `Precio admin: $ ${precioAdmin.toLocaleString("es-MX")}`
            ));
        }

        const actions = crearElemento("div", "admin-product-actions");
        const editButton = crearElemento("button", "btn-edit");
        editButton.type = "button";
        editButton.innerHTML = pencilIconSvg;
        editButton.dataset.productEdit = product.id;
        editButton.setAttribute("aria-label", `Editar producto ${product.nombre}`);
        editButton.title = "Editar producto";
        const deleteButton = crearElemento("button", "btn-delete");
        deleteButton.type = "button";
        deleteButton.innerHTML = trashIconSvg;
        deleteButton.dataset.productDelete = product.id;
        deleteButton.setAttribute("aria-label", `Eliminar producto ${product.nombre}`);
        deleteButton.title = "Eliminar producto";
        actions.append(editButton, deleteButton);
        details.append(actions);
        const stockButton = crearElemento("button", "btn-agotado", agotado ? "Reactivar producto" : "Marcar como agotado");
        stockButton.type = "button";
        stockButton.dataset.toggleAgotado = product.id;
        stockButton.setAttribute("aria-pressed", agotado ? "true" : "false");
        stockButton.setAttribute("aria-label", agotado
            ? `Reactivar producto ${product.nombre}`
            : `Marcar como agotado el producto ${product.nombre}`);
        details.append(stockButton);
        card.append(image, details);
        if (agotado) card.append(crearElemento("span", "producto-agotado-badge", "Agotado"));
        productList.append(card);
    });
}

async function loadProducts() {
    elemento("products-status").textContent = "Cargando productos...";
    try {
        const products = await request("/api/distributor/products");
        cachedProducts = products;
        renderProducts(products);
        elemento("products-status").textContent = "";
    } catch (error) {
        elemento("products-status").textContent = error.message;
    }
}

function setStoreBrandingControlsDisabled(disabled) {
    elemento("distributor-store-branding-form").querySelectorAll("input, button").forEach(control => {
        control.disabled = disabled;
    });
}

function updateStoreBrandingPreview() {
    const preview = elemento("distributor-store-logo-preview");
    const emptyMessage = elemento("distributor-store-logo-empty");
    const removeLogo = elemento("distributor-store-logo-remove");
    const selectedFile = elemento("distributor-store-logo").files[0];
    if (storeBrandingPreviewUrl) {
        URL.revokeObjectURL(storeBrandingPreviewUrl);
        storeBrandingPreviewUrl = null;
    }

    if (selectedFile) {
        storeBrandingPreviewUrl = URL.createObjectURL(selectedFile);
        preview.src = storeBrandingPreviewUrl;
        preview.hidden = false;
        emptyMessage.hidden = true;
        removeLogo.checked = false;
        removeLogo.disabled = true;
    } else if (removeLogo.checked) {
        preview.removeAttribute("src");
        preview.hidden = true;
        emptyMessage.textContent = "El logo se quitará al guardar.";
        emptyMessage.hidden = false;
        removeLogo.disabled = !savedStoreLogo;
    } else {
        if (savedStoreLogo) preview.src = savedStoreLogo;
        else preview.removeAttribute("src");
        preview.hidden = !savedStoreLogo;
        emptyMessage.textContent = "Aún no hay un logo configurado.";
        emptyMessage.hidden = Boolean(savedStoreLogo);
        removeLogo.disabled = !savedStoreLogo;
    }

    const faviconPreview = elemento("distributor-store-favicon-preview");
    const faviconEmpty = elemento("distributor-store-favicon-empty");
    const removeFavicon = elemento("distributor-store-favicon-remove");
    const faviconFile = elemento("distributor-store-favicon").files[0];
    if (storeFaviconPreviewUrl) {
        URL.revokeObjectURL(storeFaviconPreviewUrl);
        storeFaviconPreviewUrl = null;
    }
    if (faviconFile) {
        storeFaviconPreviewUrl = URL.createObjectURL(faviconFile);
        faviconPreview.src = storeFaviconPreviewUrl;
        faviconPreview.hidden = false;
        faviconEmpty.hidden = true;
        removeFavicon.checked = false;
        removeFavicon.disabled = true;
    } else if (removeFavicon.checked && savedStoreFavicon) {
        faviconPreview.removeAttribute("src");
        faviconPreview.hidden = true;
        faviconEmpty.textContent = "El favicon se quitará al guardar.";
        faviconEmpty.hidden = false;
        removeFavicon.disabled = false;
    } else {
        if (savedStoreFavicon) faviconPreview.src = savedStoreFavicon;
        else faviconPreview.removeAttribute("src");
        faviconPreview.hidden = !savedStoreFavicon;
        faviconEmpty.textContent = "Aún no hay un favicon configurado.";
        faviconEmpty.hidden = Boolean(savedStoreFavicon);
        removeFavicon.disabled = !savedStoreFavicon;
    }

    distributorHeroSlots.forEach((slot, index) => {
        const preview = elemento(`distributor-store-hero-${slot}-preview`);
        const emptyMessage = elemento(`distributor-store-hero-${slot}-empty`);
        const removeHero = elemento(`distributor-store-hero-${slot}-remove`);
        const heroFile = elemento(`distributor-store-hero-${slot}`).files[0];
        const savedHero = savedStoreHeroImages[index] || "";
        if (distributorHeroPreviewUrls[index]) {
            URL.revokeObjectURL(distributorHeroPreviewUrls[index]);
            distributorHeroPreviewUrls[index] = "";
        }
        if (heroFile) {
            distributorHeroPreviewUrls[index] = URL.createObjectURL(heroFile);
            preview.src = distributorHeroPreviewUrls[index];
            preview.hidden = false;
            emptyMessage.hidden = true;
            removeHero.checked = false;
            removeHero.disabled = true;
        } else if (removeHero.checked && savedHero) {
            preview.removeAttribute("src");
            preview.hidden = true;
            emptyMessage.textContent = "La imagen se quitará al guardar.";
            emptyMessage.hidden = false;
            removeHero.disabled = false;
        } else {
            if (savedHero) preview.src = savedHero;
            else preview.removeAttribute("src");
            preview.hidden = !savedHero;
            emptyMessage.textContent = "Aún no hay una imagen configurada.";
            emptyMessage.hidden = Boolean(savedHero);
            removeHero.disabled = !savedHero;
        }
    });
}

async function loadStoreBranding() {
    setStoreBrandingControlsDisabled(true);
    elemento("distributor-store-branding-status").textContent = "Cargando identidad de la tienda...";
    try {
        const branding = await request("/api/distributor/store-branding");
        elemento("distributor-store-name").value = branding.name || "";
        savedStoreLogo = branding.logo || "";
        savedStoreFavicon = branding.favicon || "";
        applyDistributorBranding(branding, distributorStorefrontBrandingCacheKey);
        elemento("distributor-store-logo").value = "";
        elemento("distributor-store-logo-remove").checked = false;
        elemento("distributor-store-favicon").value = "";
        elemento("distributor-store-favicon-remove").checked = false;
        savedStoreHeroImages = Array.isArray(branding.heroImages)
            ? [0, 1, 2, 3].map(index => String(branding.heroImages[index] || ""))
            : ["", "", "", ""];
        distributorHeroSlots.forEach(slot => {
            elemento(`distributor-store-hero-${slot}`).value = "";
            elemento(`distributor-store-hero-${slot}-remove`).checked = false;
        });
        elemento("distributor-store-branding-status").textContent = "";
    } catch (error) {
        elemento("distributor-store-branding-status").textContent = error.message;
    } finally {
        setStoreBrandingControlsDisabled(false);
        updateStoreBrandingPreview();
    }
}

function clearPreview() {
    if (previewObjectUrl) {
        URL.revokeObjectURL(previewObjectUrl);
        previewObjectUrl = null;
    }
    imagePreview.removeAttribute("src");
    imagePreview.hidden = true;
}

function restoreProductImagePreview() {
    clearPreview();
    if (editingProductImage) {
        imagePreview.src = editingProductImage;
        imagePreview.hidden = false;
    }
}

function openProductForm(product = null) {
    productForm.reset();
    clearPreview();
    editingProductId = product ? product.id : null;
    editingProductImage = product ? product.imagen : "";
    imageInput.required = !product;
    elemento("product-form-title").textContent = product ? "Editar producto" : "Agregar producto";
    elemento("product-save").textContent = product ? "Guardar cambios" : "Guardar producto";

    if (product) {
        elemento("product-name").value = product.nombre;
        elemento("product-description").value = product.descripcion || "";
        elemento("product-price").value = product.precio;
        imagePreview.src = product.imagen;
        imagePreview.hidden = false;
        elemento("product-form-status").textContent = "Si no eliges otra imagen, se conservará la actual.";
    } else {
        elemento("product-form-status").textContent = "";
    }

    const precioAdmin = product
        ? (Number(product.precioAdmin) > 0 ? Number(product.precioAdmin) : Number(product.precio) || 0)
        : 0;
    const avisoAdmin = elemento("product-admin-price");
    avisoAdmin.dataset.precio = String(precioAdmin);
    avisoAdmin.textContent = product
        ? `Precio fijado por el administrador: ${formatPrice(precioAdmin)}`
        : "Producto nuevo: el administrador aún no le asigna precio.";
    const casillaEditable = elemento("product-price-editable");
    const precioInput = elemento("product-price");
    casillaEditable.checked = true;
    precioInput.disabled = false;
    if (product) precioInput.value = String(product.precio);

    productForm.hidden = false;
    productForm.scrollIntoView({ behavior: "smooth", block: "start" });
    elemento("product-name").focus();
}

function closeProductForm() {
    productForm.hidden = true;
    productForm.reset();
    imageInput.required = true;
    editingProductId = null;
    editingProductImage = "";
    clearPreview();
    elemento("product-form-status").textContent = "";
}

function renderOrders(orders) {
    ordersList.replaceChildren();
    const visibleOrders = orders.filter(order => ordersView === "archived"
        ? order.status === "delivered"
        : order.status !== "delivered");
    if (visibleOrders.length === 0) {
        ordersList.append(crearElemento(
            "p",
            "admin-order-empty",
            ordersView === "archived" ? "Todavía no hay pedidos archivados." : "No hay pedidos pendientes."
        ));
        return;
    }

    visibleOrders.forEach(order => {
        const row = crearElemento("article", "admin-order-summary");
        const summary = document.createElement("div");
        summary.append(
            crearElemento("h3", "", `Pedido ${order.id}`),
            crearElemento("p", "", `${order.nombre} · ${new Date(order.createdAt).toLocaleString("es-CO")}`),
            crearElemento("p", "admin-order-profit", `Ganancia: ${formatPrice(calcularGananciaPedido(order))}`)
        );

        const actions = crearElemento("div", "admin-order-summary-actions");
        actions.append(crearElemento("span", "", order.status === "delivered" ? "Archivado" : "Pendiente"));
        if (ordersView === "pending") {
            const deleteButton = crearElemento("button", "admin-order-delete");
            deleteButton.type = "button";
            deleteButton.innerHTML = trashIconSvg;
            deleteButton.dataset.orderDelete = order.id;
            deleteButton.setAttribute("aria-label", `Eliminar pedido ${order.id}`);
            deleteButton.title = "Eliminar pedido";
            actions.append(deleteButton);
        }
        const viewLink = crearElemento("a", "admin-order-view", "Ver pedido");
        viewLink.href = "#detalle-pedido";
        viewLink.dataset.orderView = order.id;
        actions.append(viewLink);
        row.append(summary, actions);
        ordersList.append(row);
    });
}

const sonidoPedidosKey = "sonido-pedidos-activo-distribuidor";
let sonidoPedidosActivo = true;

function leerPreferenciaSonidoPedidos() {
    try {
        return localStorage.getItem(sonidoPedidosKey) !== "false";
    } catch {
        return true;
    }
}

function actualizarBotonSonidoPedidos() {
    const boton = elemento("btn-sonido-pedidos");
    if (!boton) return;
    boton.textContent = sonidoPedidosActivo ? "🔔 Sonido: activado" : "🔕 Sonido: desactivado";
    boton.setAttribute("aria-pressed", String(sonidoPedidosActivo));
    boton.title = sonidoPedidosActivo
        ? "Sonido de pedidos nuevos activado (clic para desactivar)"
        : "Sonido de pedidos nuevos desactivado (clic para activar)";
}

function guardarPreferenciaSonidoPedidos() {
    try {
        localStorage.setItem(sonidoPedidosKey, String(sonidoPedidosActivo));
    } catch {
        // El almacenamiento local no está disponible.
    }
}

let audioPedidosContext = null;
let audioPedidosDesbloqueado = false;
let tituloPedidoTimer = null;
let tituloOriginal = document.title;

function obtenerAudioContexto() {
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return null;
    if (!audioPedidosContext) audioPedidosContext = new AudioCtx();
    return audioPedidosContext;
}

function desbloquearAudioPedidos() {
    try {
        const ctx = obtenerAudioContexto();
        if (!ctx) return;
        if (ctx.state === "suspended") ctx.resume().catch(() => {});
        const silencio = ctx.createBufferSource();
        silencio.buffer = ctx.createBuffer(1, 1, 22050);
        silencio.connect(ctx.destination);
        silencio.start(0);
        audioPedidosDesbloqueado = ctx.state === "running";
    } catch {
        // El navegador no permite preparar el audio.
    }
}

["pointerdown", "keydown", "touchstart"].forEach(evento => {
    window.addEventListener(evento, desbloquearAudioPedidos, { once: true, passive: true });
});

async function reproducirSonidoPedido() {
    try {
        const ctx = obtenerAudioContexto();
        if (!ctx) return;
        if (ctx.state === "suspended") {
            try {
                await ctx.resume();
            } catch {
                return;
            }
        }
        audioPedidosDesbloqueado = ctx.state === "running";

        const maestro = ctx.createGain();
        maestro.gain.value = 2.6;
        const compresor = ctx.createDynamicsCompressor();
        compresor.threshold.value = -24;
        compresor.knee.value = 18;
        compresor.ratio.value = 12;
        compresor.attack.value = 0.002;
        compresor.release.value = 0.2;
        maestro.connect(compresor).connect(ctx.destination);

        const notas = [880, 1174.66, 1567.98, 1174.66];
        [0, 0.95].forEach(desplazamiento => {
            notas.forEach((frecuencia, indice) => {
                const inicio = ctx.currentTime + desplazamiento + indice * 0.19;

                const oscilador = ctx.createOscillator();
                const ganancia = ctx.createGain();
                oscilador.type = "triangle";
                oscilador.frequency.value = frecuencia;
                ganancia.gain.setValueAtTime(0.0001, inicio);
                ganancia.gain.exponentialRampToValueAtTime(0.95, inicio + 0.02);
                ganancia.gain.exponentialRampToValueAtTime(0.0001, inicio + 0.36);
                oscilador.connect(ganancia).connect(maestro);
                oscilador.start(inicio);
                oscilador.stop(inicio + 0.38);

                const brillo = ctx.createOscillator();
                const gananciaBrillo = ctx.createGain();
                brillo.type = "square";
                brillo.frequency.value = frecuencia * 2;
                gananciaBrillo.gain.setValueAtTime(0.0001, inicio);
                gananciaBrillo.gain.exponentialRampToValueAtTime(0.2, inicio + 0.02);
                gananciaBrillo.gain.exponentialRampToValueAtTime(0.0001, inicio + 0.2);
                brillo.connect(gananciaBrillo).connect(maestro);
                brillo.start(inicio);
                brillo.stop(inicio + 0.22);
            });
        });
    } catch {
        // El navegador bloqueó la reproducción de audio.
    }
}

function parpadearTituloPedido() {
    if (tituloPedidoTimer) return;
    tituloOriginal = document.title;
    let visible = false;
    document.title = "🔔 ¡Nuevo pedido!";
    tituloPedidoTimer = setInterval(() => {
        visible = !visible;
        document.title = visible ? tituloOriginal : "🔔 ¡Nuevo pedido!";
    }, 1000);
    const detener = () => {
        if (tituloPedidoTimer) clearInterval(tituloPedidoTimer);
        tituloPedidoTimer = null;
        document.title = tituloOriginal;
        window.removeEventListener("focus", detener);
        document.removeEventListener("visibilitychange", alCambiarVisibilidad);
    };
    const alCambiarVisibilidad = () => {
        if (!document.hidden) detener();
    };
    window.addEventListener("focus", detener);
    document.addEventListener("visibilitychange", alCambiarVisibilidad);
    setTimeout(detener, 60000);
}

function reproducirVozPedido(cantidad) {
    try {
        if (!("speechSynthesis" in window)) return;
        const mensaje = new SpeechSynthesisUtterance(
            cantidad === 1 ? "Tienes un pedido nuevo" : `Tienes ${cantidad} pedidos nuevos`
        );
        const voces = window.speechSynthesis.getVoices?.() || [];
        const vozEspanol = voces.find(voz => /^es/i.test(voz.lang));
        if (vozEspanol) mensaje.voice = vozEspanol;
        mensaje.lang = vozEspanol?.lang || "es-CO";
        mensaje.rate = 1;
        mensaje.volume = 1;
        window.speechSynthesis.cancel();
        window.speechSynthesis.speak(mensaje);
    } catch {
        // Sin síntesis de voz disponible.
    }
}

function anunciarPedidoNuevo(cantidad) {
    if (sonidoPedidosActivo) {
        reproducirSonidoPedido();
        reproducirVozPedido(cantidad);
    }
    parpadearTituloPedido();
}

sonidoPedidosActivo = leerPreferenciaSonidoPedidos();
actualizarBotonSonidoPedidos();
elemento("btn-sonido-pedidos")?.addEventListener("click", () => {
    sonidoPedidosActivo = !sonidoPedidosActivo;
    guardarPreferenciaSonidoPedidos();
    actualizarBotonSonidoPedidos();
    if (sonidoPedidosActivo) reproducirSonidoPedido();
});

function formatearValorCompacto(valor) {
    const numero = Number(valor) || 0;
    if (Math.abs(numero) >= 1000000) return `$${(numero / 1000000).toFixed(1)}M`;
    if (Math.abs(numero) >= 1000) return `$${Math.round(numero / 1000)}k`;
    return `$${Math.round(numero)}`;
}

function renderKpisEstadisticas(totales, visitas) {
    const contenedor = elemento("stats-kpis");
    if (!contenedor) return;
    const items = [
        { label: "Ingresos totales", value: formatPrice(totales.revenue || 0), hint: `Entregados: ${formatPrice(totales.deliveredRevenue || 0)}` },
        { label: "Ganancia", value: formatPrice(totales.ganancia || 0), hint: `Entregada: ${formatPrice(totales.deliveredGanancia || 0)} · Pendiente: ${formatPrice(totales.pendingGanancia || 0)}`, highlight: true },
        { label: "Pedidos", value: String(totales.orders || 0), hint: `${totales.delivered || 0} entregados · ${totales.pending || 0} pendientes` },
        { label: "Ticket promedio", value: formatPrice(totales.averageTicket || 0), hint: `${totales.unitsSold || 0} unidades vendidas` },
        { label: "Por entregar", value: formatPrice(totales.pendingRevenue || 0), hint: `${totales.pending || 0} pedidos pendientes` }
    ];
    if (visitas) {
        items.push({
            label: "Visitas",
            value: String(visitas.total || 0),
            hint: `Hoy: ${visitas.today || 0}`
        });
        items.push({
            label: "Conversión",
            value: `${Number(visitas.conversion) || 0}%`,
            hint: "Pedidos ÷ visitas"
        });
    }
    contenedor.replaceChildren(...items.map(item => {
        const card = crearElemento("article", "stats-kpi");
        if (item.highlight) card.classList.add("stats-kpi-highlight");
        card.append(
            crearElemento("span", "stats-kpi-label", item.label),
            crearElemento("strong", "stats-kpi-value", item.value),
            crearElemento("span", "stats-kpi-hint", item.hint)
        );
        return card;
    }));
}

function renderGraficoEstadisticas(contenedorId, puntos, opciones = {}) {
    const contenedor = elemento(contenedorId);
    if (!contenedor) return;
    const datos = Array.isArray(puntos) ? puntos : [];
    if (!datos.length) {
        contenedor.replaceChildren(crearElemento("p", "stats-empty", opciones.vacio || "Sin datos todavía."));
        return;
    }
    const color = opciones.color || "#A020F0";
    const colorArea = opciones.colorArea || "rgba(121, 0, 255, 0.18)";
    const formatear = typeof opciones.formatear === "function" ? opciones.formatear : valor => String(valor);
    const ancho = 720;
    const alto = 240;
    const margen = { top: 18, right: 18, bottom: 30, left: 62 };
    const maximo = Math.max(1, ...datos.map(punto => Number(punto.valor) || 0));
    const anchoUtil = ancho - margen.left - margen.right;
    const altoUtil = alto - margen.top - margen.bottom;
    const pasoX = datos.length > 1 ? anchoUtil / (datos.length - 1) : 0;
    const x = indice => margen.left + indice * pasoX;
    const y = valor => margen.top + altoUtil * (1 - (Number(valor) || 0) / maximo);
    const baseY = (margen.top + altoUtil).toFixed(1);
    const puntosTexto = datos.map((punto, indice) => `${x(indice).toFixed(1)},${y(punto.valor).toFixed(1)}`).join(" ");
    const area = `M ${x(0).toFixed(1)},${baseY} L ${datos
        .map((punto, indice) => `${x(indice).toFixed(1)},${y(punto.valor).toFixed(1)}`)
        .join(" L ")} L ${x(datos.length - 1).toFixed(1)},${baseY} Z`;
    const rejilla = [0, 0.5, 1].map(fraccion => {
        const valor = maximo * fraccion;
        const lineaY = y(valor).toFixed(1);
        return `<line x1="${margen.left}" y1="${lineaY}" x2="${ancho - margen.right}" y2="${lineaY}" stroke="rgba(160, 160, 200, 0.18)" stroke-width="1"/>`
            + `<text x="${margen.left - 8}" y="${(Number(lineaY) + 4).toFixed(1)}" text-anchor="end" font-size="11" fill="#B8B8CC">${formatear(valor, true)}</text>`;
    }).join("");
    const circulos = datos.map((punto, indice) => (Number(punto.valor) > 0
        ? `<circle cx="${x(indice).toFixed(1)}" cy="${y(punto.valor).toFixed(1)}" r="4" fill="${color}" stroke="#0b0c18" stroke-width="2"/>`
        : "")).join("");
    const etiquetas = datos.map((punto, indice) => {
        if (indice !== 0 && indice !== datos.length - 1 && indice !== Math.floor(datos.length / 2)) return "";
        const [, mes, numeroDia] = String(punto.date || "").split("-");
        return `<text x="${x(indice).toFixed(1)}" y="${alto - 8}" text-anchor="middle" font-size="11" fill="#B8B8CC">${numeroDia || ""}/${mes || ""}</text>`;
    }).join("");
    contenedor.innerHTML = `<svg viewBox="0 0 ${ancho} ${alto}" role="img" aria-label="${opciones.ariaLabel || "Gráfico por día"}">`
        + `${rejilla}`
        + `<path d="${area}" fill="${colorArea}"/>`
        + `<polyline points="${puntosTexto}" fill="none" stroke="${color}" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"/>`
        + `${circulos}${etiquetas}</svg>`;
}

function renderGraficoIngresos(diarios) {
    renderGraficoEstadisticas("stats-chart-revenue", (Array.isArray(diarios) ? diarios : []).map(dia => ({
        date: dia.date,
        valor: dia.revenue
    })), {
        color: "#6678e5",
        colorArea: "rgba(102, 120, 229, 0.16)",
        formatear: valor => formatearValorCompacto(valor),
        ariaLabel: "Ingresos por día en los últimos 14 días"
    });
}

function renderGraficoVisitas(visitas) {
    renderGraficoEstadisticas("stats-chart-visits", (visitas?.daily || []).map(dia => ({
        date: dia.date,
        valor: dia.count
    })), {
        color: "#087CFF",
        colorArea: "rgba(8, 124, 255, 0.2)",
        formatear: valor => String(Math.round(Number(valor) || 0)),
        ariaLabel: "Visitas por día en los últimos 14 días",
        vacio: "Aún no hay visitas registradas."
    });
}

function renderBarrasEstadisticas(contenedorId, items, textoVacio) {
    const contenedor = elemento(contenedorId);
    if (!contenedor) return;
    const lista = Array.isArray(items) ? items : [];
    if (!lista.length) {
        contenedor.replaceChildren(crearElemento("p", "stats-empty", textoVacio || "Sin datos todavía."));
        return;
    }
    const maximo = Math.max(1, ...lista.map(item => Number(item.valor) || 0));
    contenedor.replaceChildren(...lista.map(item => {
        const fila = crearElemento("div", "stats-bar-row");
        const cabecera = crearElemento("div", "stats-bar-head");
        cabecera.append(
            crearElemento("span", "", item.nombre),
            crearElemento("span", "", item.texto)
        );
        const pista = crearElemento("div", "stats-bar-track");
        const relleno = crearElemento("div", "stats-bar-fill");
        relleno.style.width = `${Math.max(4, Math.round(((Number(item.valor) || 0) / maximo) * 100))}%`;
        pista.append(relleno);
        fila.append(cabecera, pista);
        return fila;
    }));
}

async function cargarEstadisticas() {
    const estado = elemento("stats-status");
    if (!estado) return;
    estado.textContent = "Calculando estadísticas...";
    try {
        const datos = await request("/api/distributor/stats");
        renderKpisEstadisticas(datos.totals || {}, datos.visits);
        renderGraficoIngresos(datos.daily);
        renderGraficoVisitas(datos.visits);
        const resumenVisitas = elemento("stats-visits-summary");
        if (resumenVisitas && datos.visits) {
            resumenVisitas.textContent = `Hoy: ${datos.visits.today || 0} · Total: ${datos.visits.total || 0}`;
            resumenVisitas.classList.toggle("sube", (Number(datos.visits.today) || 0) > 0);
        }
        const tendencia = elemento("stats-trend");
        if (tendencia) {
            const porcentaje = Number(datos.trend?.percent) || 0;
            const sube = porcentaje >= 0;
            tendencia.classList.toggle("sube", sube && porcentaje > 0);
            tendencia.classList.toggle("baja", !sube);
            tendencia.textContent = `${sube ? "▲" : "▼"} ${Math.abs(porcentaje)}% vs 7 días anteriores`;
        }
        renderBarrasEstadisticas("stats-top-products", (datos.topProducts || []).map(producto => ({
            nombre: producto.nombre,
            valor: producto.ingresos,
            texto: `${formatPrice(producto.ingresos)} · ${producto.unidades} u.${Number(producto.ganancia) ? ` · gan. ${formatPrice(producto.ganancia)}` : ""}`
        })), "Aún no hay productos vendidos.");
        renderBarrasEstadisticas("stats-payment-methods", (datos.paymentMethods || []).map(metodo => ({
            nombre: metodo.nombre,
            valor: metodo.ingresos,
            texto: `${formatPrice(metodo.ingresos)} · ${metodo.pedidos} ped.`
        })), "Aún no hay pagos registrados.");
        estado.textContent = "";
    } catch (error) {
        estado.textContent = error.message;
    }
}

elemento("stats-refresh")?.addEventListener("click", cargarEstadisticas);

async function loadOrders() {
    try {
        const orders = await request("/api/distributor/orders");
        cachedOrders = orders;
        if (knownOrderIds) {
            const newOrders = orders.filter(order => !knownOrderIds.has(String(order.id)));
            if (newOrders.length) {
                elemento("orders-status").textContent = newOrders.length === 1
                    ? "Llegó un nuevo pedido."
                    : `Llegaron ${newOrders.length} nuevos pedidos.`;
                anunciarPedidoNuevo(newOrders.length);
            }
        } else {
            const pendingCount = orders.filter(order => order.status !== "delivered").length;
            elemento("orders-status").textContent = pendingCount
                ? `Tienes ${pendingCount} pedido${pendingCount === 1 ? "" : "s"} pendiente${pendingCount === 1 ? "" : "s"} de entrega.`
                : "";
        }
        knownOrderIds = new Set(orders.map(order => String(order.id)));
        const visibleCount = orders.filter(order => ordersView === "archived"
            ? order.status === "delivered"
            : order.status !== "delivered").length;
        elemento("orders-count").textContent = `${visibleCount} ${ordersView === "archived" ? "archivados" : "pendientes"}`;
        renderOrders(orders);
    } catch (error) {
        elemento("orders-status").textContent = error.message;
    }
}

function renderOrderDetails(order, openDialog = true) {
    orderDetailsContent.replaceChildren();
    elemento("order-details-status").textContent = "";

    const card = crearElemento("article", "admin-order");
    const heading = crearElemento("div", "admin-order-heading");
    heading.append(
        crearElemento("strong", "", `Pedido ${order.id}`),
        crearElemento("span", "", order.status === "delivered" ? "Archivado · Entregado" : "Pendiente de entrega")
    );
    card.append(heading);

    const paymentMethodName = order.metodoPagoNombre || ({
        nequi: "Nequi",
        daviplata: "Daviplata",
        breb: "Bre-B"
    }[order.metodoPago] || order.metodoPago);
    card.append(
        crearElemento("p", "", `Cliente: ${order.nombre}`),
        crearElemento("p", "", `Correo: ${order.email}`)
    );
    if (order.distributorName) {
        card.append(crearElemento("p", "", `Distribuidor: ${order.distributorName} · ${order.distributorEmail}`));
    }
    card.append(
        crearElemento("p", "", `Pago: ${paymentMethodName} · ${order.cuentaPago}`),
        crearElemento("p", "", `Fecha: ${new Date(order.createdAt).toLocaleString("es-CO")}`)
    );

    const items = document.createElement("ul");
    order.productos.forEach(product => {
        items.append(crearElemento("li", "", `${product.nombre} x${product.cantidad} — ${formatPrice(product.subtotal)}`));
    });
    card.append(items, crearElemento("p", "admin-order-total", `Total: ${formatPrice(order.total)}`));
    card.append(crearElemento("p", "admin-order-profit", `Ganancia: ${formatPrice(calcularGananciaPedido(order))}`));

    if (order.comprobante) {
        const receiptUrl = `/api/distributor/orders/${encodeURIComponent(order.id)}/receipt`;
        const receiptLink = document.createElement("a");
        receiptLink.className = "admin-order-receipt-link";
        receiptLink.href = receiptUrl;
        receiptLink.target = "_blank";
        receiptLink.rel = "noopener";
        receiptLink.setAttribute("aria-label", `Abrir comprobante del pedido ${order.id}`);

        const receiptImage = document.createElement("img");
        receiptImage.className = "admin-order-receipt";
        receiptImage.src = receiptUrl;
        receiptImage.alt = `Comprobante de pago del pedido ${order.id}`;
        receiptImage.loading = "lazy";
        receiptLink.append(receiptImage);
        card.append(crearElemento("p", "", "Comprobante de pago:"), receiptLink);
    }

    if (order.status === "delivered") {
        card.append(crearElemento("p", "admin-order-delivered-text", `Texto entregado al cliente: ${order.deliveryText || ""}`));
    } else {
        if (!order.canTrackDelivery) {
            card.append(crearElemento("p", "admin-order-legacy-notice", "Este pedido es anterior al seguimiento en la página."));
        }
        const deliveryInput = document.createElement("textarea");
        deliveryInput.className = "admin-order-delivery-text";
        deliveryInput.rows = 3;
        deliveryInput.maxLength = 10000;
        deliveryInput.value = defaultDeliveryText;
        deliveryInput.placeholder = "Escribe el texto o los datos del pedido para el cliente";
        deliveryInput.setAttribute("aria-label", `Texto para entregar al cliente del pedido ${order.id}`);

        const deliverButton = crearElemento("button", "admin-order-deliver", "Entregar pedido");
        deliverButton.type = "button";
        deliverButton.dataset.orderDeliver = order.id;
        card.append(deliveryInput, deliverButton);
    }

    orderDetailsContent.append(card);
    if (openDialog && !orderDetailsDialog.open) orderDetailsDialog.showModal();
}

function setPaymentAccountControlsDisabled(disabled) {
    elemento("payment-accounts-form").querySelectorAll("input, button, select").forEach(control => {
        control.disabled = disabled;
    });
    if (!disabled) updatePaymentMethodControls();
}

async function loadPaymentAccounts() {
    setPaymentAccountControlsDisabled(true);
    setWhatsAppControlsDisabled(true);
    elemento("payment-accounts-status").textContent = "Cargando cuentas...";
    elemento("whatsapp-status").textContent = "Cargando número...";
    try {
        const accounts = await request("/api/distributor/payment-accounts");
        elemento("account-nequi").value = accounts.nequi || "";
        elemento("account-daviplata").value = accounts.daviplata || "";
        elemento("account-breb").value = accounts.breb || "";
        elemento("account-nequi-name").value = accounts.nequiNombre || "Nequi";
        elemento("account-daviplata-name").value = accounts.daviplataNombre || "Daviplata";
        elemento("account-breb-name").value = accounts.brebNombre || "Bre-B";
        elemento("whatsapp-number").value = accounts.whatsapp || "";
        renderAdditionalPaymentMethods(Array.isArray(accounts.metodosAdicionales) ? accounts.metodosAdicionales : []);
        elemento("payment-accounts-status").textContent = "";
        elemento("whatsapp-status").textContent = "";
    } catch (error) {
        elemento("payment-accounts-status").textContent = error.message;
        elemento("whatsapp-status").textContent = error.message;
    } finally {
        setPaymentAccountControlsDisabled(false);
        setWhatsAppControlsDisabled(false);
    }
}

function setWhatsAppControlsDisabled(disabled) {
    elemento("whatsapp-settings-form").querySelectorAll("input, button").forEach(control => {
        control.disabled = disabled;
    });
}

function createAdditionalPaymentMethod(method = {}) {
    const group = document.createElement("div");
    group.className = "payment-account-group payment-account-extra";
    group.dataset.methodId = method.id || `bank-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
    group.setAttribute("role", "group");
    group.setAttribute("aria-label", "Banco adicional");

    const nameField = document.createElement("div");
    nameField.className = "form-field";
    const nameLabel = crearElemento("label", "", "Nombre del banco o método");
    const nameInput = document.createElement("input");
    nameInput.type = "text";
    nameInput.maxLength = 40;
    nameInput.required = true;
    nameInput.dataset.methodName = "";
    nameInput.value = method.nombre || "";
    nameField.append(nameLabel, nameInput);
    nameLabel.htmlFor = `payment-name-${group.dataset.methodId}`;
    nameInput.id = nameLabel.htmlFor;

    const accountField = document.createElement("div");
    accountField.className = "form-field";
    const accountLabel = crearElemento("label", "", "Número de cuenta, celular o llave");
    const accountInput = document.createElement("input");
    accountInput.type = "text";
    accountInput.maxLength = 60;
    accountInput.required = true;
    accountInput.dataset.methodAccount = "";
    accountInput.value = method.cuenta || "";
    accountField.append(accountLabel, accountInput);
    accountLabel.htmlFor = `payment-account-${group.dataset.methodId}`;
    accountInput.id = accountLabel.htmlFor;

    group.append(nameField, accountField);
    return group;
}

function getAdditionalPaymentMethods() {
    return [...elemento("additional-payment-methods").querySelectorAll(".payment-account-extra")].map(group => ({
        id: group.dataset.methodId,
        nombre: group.querySelector("[data-method-name]").value.trim(),
        cuenta: group.querySelector("[data-method-account]").value.trim()
    }));
}

function updatePaymentMethodControls() {
    const fixedMethods = fixedPaymentMethods.map(method => {
        const account = elemento(method.accountInputId).value.trim();
        elemento(method.accountInputId).closest(".payment-account-group").hidden = !account;
        return {
            id: method.id,
            nombre: elemento(method.nameInputId).value.trim() || method.id,
            cuenta: account
        };
    });
    const methods = [
        ...fixedMethods.filter(method => method.cuenta),
        ...getAdditionalPaymentMethods()
    ];
    const select = elemento("payment-method-to-delete");
    const selectedId = select.value;
    const placeholder = crearElemento("option", "", "Selecciona un banco");
    placeholder.value = "";
    const options = [placeholder];
    methods.forEach(method => {
        const option = crearElemento("option", "", method.nombre || "Banco adicional");
        option.value = method.id;
        options.push(option);
    });
    select.replaceChildren(...options);
    if (methods.some(method => method.id === selectedId)) select.value = selectedId;
    select.disabled = methods.length === 0;
    elemento("btn-delete-payment-method").disabled = !select.value;
    elemento("btn-add-payment-method").disabled = getAdditionalPaymentMethods().length >= maxAdditionalPaymentMethods;
}

function renderAdditionalPaymentMethods(methods) {
    const container = elemento("additional-payment-methods");
    container.replaceChildren(...methods.map(createAdditionalPaymentMethod));
    updatePaymentMethodControls();
}

loginForm.addEventListener("submit", async event => {
    event.preventDefault();
    const submitButton = loginForm.querySelector('button[type="submit"]');
    submitButton.disabled = true;
    elemento("login-status").textContent = "Verificando acceso...";

    try {
        const result = await request("/api/distributor/login", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
                email: elemento("distributor-email").value.trim(),
                password: elemento("distributor-password").value
            })
        });
        elemento("distributor-password").value = "";
        await showDashboard(result.name, result.slug || result.id);
    } catch (error) {
        elemento("login-status").textContent = error.message;
    } finally {
        submitButton.disabled = false;
    }
});

elemento("distributor-logout").addEventListener("click", async () => {
    try {
        await request("/api/distributor/logout", { method: "POST" });
        if (ordersRefreshTimer) clearInterval(ordersRefreshTimer);
        ordersRefreshTimer = null;
        closeProductForm();
        loginForm.reset();
        showLogin("Sesión cerrada.");
        await loadPublicDistributorBranding();
    } catch (error) {
        elemento("products-status").textContent = error.message;
    }
});

elemento("distributor-customer-store-copy").addEventListener("click", async () => {
    const storeUrl = elemento("distributor-customer-store-url");
    const status = elemento("distributor-customer-store-status");
    try {
        if (!navigator.clipboard?.writeText) {
            throw new Error("el navegador no permite copiar automáticamente");
        }
        await navigator.clipboard.writeText(storeUrl.value);
        status.textContent = "Enlace copiado. Compártelo con tus clientes.";
    } catch (error) {
        storeUrl.focus();
        storeUrl.select();
        status.textContent = `${error.message}. El enlace quedó seleccionado para copiarlo manualmente.`;
    }
});

document.querySelectorAll("[data-distributor-view]").forEach(button => {
    button.addEventListener("click", () => setActiveView(button.dataset.distributorView));
});

elemento("product-form-toggle").addEventListener("click", () => {
    openProductForm();
});

elemento("product-form-cancel").addEventListener("click", closeProductForm);

imageInput.addEventListener("change", () => {
    const file = imageInput.files[0];
    if (!file) {
        restoreProductImagePreview();
        return;
    }
    const allowedTypes = ["image/jpeg", "image/png", "image/webp"];
    if (!allowedTypes.includes(file.type)) {
        imageInput.value = "";
        restoreProductImagePreview();
        elemento("product-form-status").textContent = "Selecciona una imagen JPG, PNG o WebP.";
        return;
    }
    if (file.size > 5 * 1024 * 1024) {
        imageInput.value = "";
        restoreProductImagePreview();
        elemento("product-form-status").textContent = "La imagen no puede superar 5 MB.";
        return;
    }
    clearPreview();
    previewObjectUrl = URL.createObjectURL(file);
    imagePreview.src = previewObjectUrl;
    imagePreview.hidden = false;
    elemento("product-form-status").textContent = `Imagen seleccionada: ${file.name}`;
});

elemento("product-price-editable").addEventListener("change", event => {
    const precioInput = elemento("product-price");
    precioInput.disabled = !event.target.checked;
    if (!event.target.checked) {
        const precioAdmin = Number(elemento("product-admin-price").dataset.precio) || 0;
        if (precioAdmin > 0) precioInput.value = String(precioAdmin);
    }
});

productForm.addEventListener("submit", async event => {
    event.preventDefault();
    const submitButton = elemento("product-save");
    submitButton.disabled = true;
    elemento("product-form-status").textContent = "Guardando producto...";
    const formData = new FormData();
    formData.append("nombre", elemento("product-name").value.trim());
    formData.append("descripcion", elemento("product-description").value.trim());
    const precioEditable = elemento("product-price-editable").checked;
    const precioCliente = precioEditable
        ? elemento("product-price").value
        : String(Number(elemento("product-admin-price").dataset.precio) || elemento("product-price").value);
    formData.append("precio", precioCliente);
    if (imageInput.files[0]) formData.append("image", imageInput.files[0]);

    try {
        const url = editingProductId
            ? `/api/distributor/products/${encodeURIComponent(editingProductId)}`
            : "/api/distributor/products";
        await request(url, { method: editingProductId ? "PUT" : "POST", body: formData });
        const savedAsEdit = Boolean(editingProductId);
        closeProductForm();
        await loadProducts();
        elemento("products-status").textContent = savedAsEdit
            ? "Producto actualizado correctamente."
            : "Producto agregado correctamente.";
    } catch (error) {
        elemento("product-form-status").textContent = error.message;
    } finally {
        submitButton.disabled = false;
    }
});

productList.addEventListener("click", async event => {
    const button = event.target.closest("button");
    if (!button) return;

    if (button.dataset.toggleAgotado) {
        const product = cachedProducts.find(item => String(item.id) === button.dataset.toggleAgotado);
        if (!product) return;
        button.disabled = true;
        try {
            await request(`/api/distributor/products/${encodeURIComponent(product.id)}/agotado`, {
                method: "PATCH",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ agotado: !product.agotado })
            });
            await loadProducts();
            elemento("products-status").textContent = product.agotado
                ? `«${product.nombre}» está disponible de nuevo.`
                : `«${product.nombre}» se marcó como agotado.`;
        } catch (error) {
            elemento("products-status").textContent = error.message;
            button.disabled = false;
        }
        return;
    }

    if (button.dataset.productEdit) {
        const product = cachedProducts.find(item => String(item.id) === button.dataset.productEdit);
        if (!product) {
            elemento("products-status").textContent = "No se encontró el producto seleccionado.";
            return;
        }
        openProductForm(product);
        return;
    }

    if (!button.dataset.productDelete || !window.confirm("¿Eliminar este producto de la tienda?")) return;
    button.disabled = true;
    try {
        await request(`/api/distributor/products/${encodeURIComponent(button.dataset.productDelete)}`, { method: "DELETE" });
        if (String(editingProductId) === button.dataset.productDelete) closeProductForm();
        await loadProducts();
        elemento("products-status").textContent = "Producto eliminado.";
    } catch (error) {
        elemento("products-status").textContent = error.message;
        button.disabled = false;
    }
});

elemento("orders-view-toggle").addEventListener("click", () => {
    ordersView = ordersView === "pending" ? "archived" : "pending";
    elemento("orders-view-toggle").textContent = ordersView === "archived" ? "Ver pendientes" : "Confirmados";
    elemento("orders-description").textContent = ordersView === "archived"
        ? "Pedidos entregados archivados."
        : "Los pedidos pendientes aparecen aquí automáticamente.";
    const visibleCount = cachedOrders.filter(order => ordersView === "archived"
        ? order.status === "delivered"
        : order.status !== "delivered").length;
    elemento("orders-count").textContent = `${visibleCount} ${ordersView === "archived" ? "archivados" : "pendientes"}`;
    renderOrders(cachedOrders);
});

ordersList.addEventListener("click", async event => {
    const deleteButton = event.target.closest("button[data-order-delete]");
    if (deleteButton) {
        if (!window.confirm("¿Eliminar este pedido recibido y su comprobante?")) return;
        deleteButton.disabled = true;
        try {
            await request(`/api/distributor/orders/${encodeURIComponent(deleteButton.dataset.orderDelete)}`, { method: "DELETE" });
            elemento("orders-status").textContent = "Pedido recibido eliminado.";
            await loadOrders();
        } catch (error) {
            elemento("orders-status").textContent = error.message;
            deleteButton.disabled = false;
        }
        return;
    }

    const viewLink = event.target.closest("a[data-order-view]");
    if (!viewLink) return;
    event.preventDefault();
    const order = cachedOrders.find(item => String(item.id) === viewLink.dataset.orderView);
    if (order) renderOrderDetails(order);
});

elemento("order-details-close").addEventListener("click", () => orderDetailsDialog.close());

orderDetailsDialog.addEventListener("click", async event => {
    const button = event.target.closest("button[data-order-deliver]");
    if (!button) return;
    const deliveryText = button.closest(".admin-order").querySelector(".admin-order-delivery-text").value.trim();
    if (!deliveryText) {
        elemento("order-details-status").textContent = "Escribe el texto del pedido antes de entregarlo.";
        return;
    }

    button.disabled = true;
    try {
        const result = await request(`/api/distributor/orders/${encodeURIComponent(button.dataset.orderDeliver)}/deliver`, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ deliveryText })
        });
        orderDetailsDialog.close();
        await loadOrders();
        elemento("orders-status").textContent = "Pedido entregado en la página; quedó archivado.";
    } catch (error) {
        elemento("order-details-status").textContent = error.message;
        button.disabled = false;
    }
});

elemento("payment-accounts-form").addEventListener("submit", async event => {
    event.preventDefault();
    setPaymentAccountControlsDisabled(true);
    elemento("payment-accounts-status").textContent = "Guardando cuentas...";
    try {
        const savedAccounts = await request("/api/distributor/payment-accounts", {
            method: "PUT",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
                nequi: elemento("account-nequi").value.trim(),
                daviplata: elemento("account-daviplata").value.trim(),
                breb: elemento("account-breb").value.trim(),
                nequiNombre: elemento("account-nequi-name").value.trim(),
                daviplataNombre: elemento("account-daviplata-name").value.trim(),
                brebNombre: elemento("account-breb-name").value.trim(),
                metodosAdicionales: getAdditionalPaymentMethods()
            })
        });
        renderAdditionalPaymentMethods(Array.isArray(savedAccounts.metodosAdicionales) ? savedAccounts.metodosAdicionales : []);
        elemento("payment-accounts-status").textContent = "Cuentas guardadas correctamente.";
    } catch (error) {
        elemento("payment-accounts-status").textContent = error.message;
    } finally {
        setPaymentAccountControlsDisabled(false);
    }
});

elemento("whatsapp-settings-form").addEventListener("submit", async event => {
    event.preventDefault();
    setWhatsAppControlsDisabled(true);
    elemento("whatsapp-status").textContent = "Guardando número...";
    try {
        const saved = await request("/api/distributor/whatsapp", {
            method: "PUT",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ whatsapp: elemento("whatsapp-number").value.trim() })
        });
        elemento("whatsapp-number").value = saved.whatsapp;
        elemento("whatsapp-status").textContent = "Número de WhatsApp guardado correctamente.";
    } catch (error) {
        elemento("whatsapp-status").textContent = error.message;
    } finally {
        setWhatsAppControlsDisabled(false);
    }
});

elemento("distributor-store-logo").addEventListener("change", () => {
    const file = elemento("distributor-store-logo").files[0];
    if (file && !["image/jpeg", "image/png", "image/webp"].includes(file.type)) {
        elemento("distributor-store-logo").value = "";
        elemento("distributor-store-branding-status").textContent = "Selecciona un logo JPG, PNG o WebP.";
    } else if (file && file.size > 5 * 1024 * 1024) {
        elemento("distributor-store-logo").value = "";
        elemento("distributor-store-branding-status").textContent = "El logo no puede superar 5 MB.";
    } else {
        elemento("distributor-store-branding-status").textContent = "";
    }
    updateStoreBrandingPreview();
});

elemento("distributor-store-logo-remove").addEventListener("change", updateStoreBrandingPreview);

elemento("distributor-store-favicon").addEventListener("change", () => {
    const file = elemento("distributor-store-favicon").files[0];
    if (file && !["image/jpeg", "image/png", "image/webp"].includes(file.type)) {
        elemento("distributor-store-favicon").value = "";
        elemento("distributor-store-branding-status").textContent = "Selecciona un favicon JPG, PNG o WebP.";
    } else if (file && file.size > 5 * 1024 * 1024) {
        elemento("distributor-store-favicon").value = "";
        elemento("distributor-store-branding-status").textContent = "El favicon no puede superar 5 MB.";
    } else {
        elemento("distributor-store-branding-status").textContent = "";
    }
    updateStoreBrandingPreview();
});

elemento("distributor-store-favicon-remove").addEventListener("change", updateStoreBrandingPreview);

distributorHeroSlots.forEach(slot => {
    elemento(`distributor-store-hero-${slot}`).addEventListener("change", () => {
        const input = elemento(`distributor-store-hero-${slot}`);
        const file = input.files[0];
        if (file && !["image/jpeg", "image/png", "image/webp"].includes(file.type)) {
            input.value = "";
            elemento("distributor-store-branding-status").textContent = "Selecciona una imagen JPG, PNG o WebP.";
        } else if (file && file.size > 5 * 1024 * 1024) {
            input.value = "";
            elemento("distributor-store-branding-status").textContent = "La imagen no puede superar 5 MB.";
        } else {
            elemento("distributor-store-branding-status").textContent = "";
        }
        updateStoreBrandingPreview();
    });
    elemento(`distributor-store-hero-${slot}-remove`).addEventListener("change", updateStoreBrandingPreview);
});

elemento("distributor-store-branding-form").addEventListener("submit", async event => {
    event.preventDefault();
    setStoreBrandingControlsDisabled(true);
    elemento("distributor-store-branding-status").textContent = "Guardando identidad...";
    try {
        const formData = new FormData();
        formData.append("name", elemento("distributor-store-name").value.trim());
        const file = elemento("distributor-store-logo").files[0];
        if (file) formData.append("logo", file);
        if (elemento("distributor-store-logo-remove").checked) formData.append("removeLogo", "true");
        const faviconFile = elemento("distributor-store-favicon").files[0];
        if (faviconFile) formData.append("favicon", faviconFile);
        if (elemento("distributor-store-favicon-remove").checked) formData.append("removeFavicon", "true");
        distributorHeroSlots.forEach(slot => {
            const heroFile = elemento(`distributor-store-hero-${slot}`).files[0];
            if (heroFile) formData.append(`hero${slot}`, heroFile);
            if (elemento(`distributor-store-hero-${slot}-remove`).checked) formData.append(`removeHero${slot}`, "true");
        });
        const branding = await request("/api/distributor/store-branding", {
            method: "PUT",
            body: formData
        });
        elemento("distributor-store-name").value = branding.name;
        elemento("distributor-store-logo").value = "";
        elemento("distributor-store-logo-remove").checked = false;
        elemento("distributor-store-favicon").value = "";
        elemento("distributor-store-favicon-remove").checked = false;
        savedStoreLogo = branding.logo || "";
        savedStoreFavicon = branding.favicon || "";
        savedStoreHeroImages = Array.isArray(branding.heroImages)
            ? [0, 1, 2, 3].map(index => String(branding.heroImages[index] || ""))
            : ["", "", "", ""];
        distributorHeroSlots.forEach(slot => {
            elemento(`distributor-store-hero-${slot}`).value = "";
            elemento(`distributor-store-hero-${slot}-remove`).checked = false;
        });
        applyDistributorBranding(branding, distributorStorefrontBrandingCacheKey);
        elemento("distributor-store-branding-status").textContent = "Nombre, logo, favicon e imágenes del banner guardados correctamente.";
    } catch (error) {
        elemento("distributor-store-branding-status").textContent = error.message;
    } finally {
        setStoreBrandingControlsDisabled(false);
        updateStoreBrandingPreview();
    }
});

elemento("btn-add-payment-method").addEventListener("click", () => {
    const methods = getAdditionalPaymentMethods();
    if (methods.length >= maxAdditionalPaymentMethods) {
        elemento("payment-accounts-status").textContent = "Puedes agregar hasta 10 bancos adicionales.";
        return;
    }
    const group = createAdditionalPaymentMethod();
    elemento("additional-payment-methods").append(group);
    updatePaymentMethodControls();
    elemento("payment-accounts-status").textContent = "";
    group.querySelector("[data-method-name]").focus();
});

elemento("additional-payment-methods").addEventListener("input", event => {
    if (event.target.matches("[data-method-name]")) updatePaymentMethodControls();
});

elemento("payment-method-to-delete").addEventListener("change", updatePaymentMethodControls);

elemento("btn-delete-payment-method").addEventListener("click", async () => {
    const selectedId = elemento("payment-method-to-delete").value;
    if (!selectedId) return;
    const button = elemento("btn-delete-payment-method");
    const select = elemento("payment-method-to-delete");
    button.disabled = true;
    select.disabled = true;
    elemento("payment-accounts-status").textContent = "Eliminando banco...";
    try {
        await request(`/api/distributor/payment-accounts/${encodeURIComponent(selectedId)}`, { method: "DELETE" });
        await loadPaymentAccounts();
        elemento("payment-accounts-status").textContent = "Banco eliminado de las opciones de pago.";
    } catch (error) {
        elemento("payment-accounts-status").textContent = error.message;
        updatePaymentMethodControls();
    }
});

elemento("payment-accounts-form").addEventListener("input", event => {
    if (event.target.matches("#account-nequi, #account-daviplata, #account-breb, #account-nequi-name, #account-daviplata-name, #account-breb-name")) {
        updatePaymentMethodControls();
    }
});

async function checkDistributorSession() {
    try {
        const session = await request("/api/distributor/session");
        if (session.authenticated) await showDashboard(session.name, session.slug || session.id);
    } catch (error) {
        elemento("login-status").textContent = error.message;
    }
}

elemento("catalog-search").addEventListener("input", event => {
    busquedaCatalogo = event.target.value.trim();
    renderProducts(cachedProducts);
});

// ===== Combos (misma pantalla que el catálogo de productos) =====
const comboForm = elemento("combo-form");
const comboList = elemento("distributor-combos");
const comboImageInput = elemento("combo-image");
const comboImagePreview = elemento("combo-image-preview");

function clearComboPreview() {
    if (comboPreviewObjectUrl) {
        URL.revokeObjectURL(comboPreviewObjectUrl);
        comboPreviewObjectUrl = null;
    }
    comboImagePreview.removeAttribute("src");
    comboImagePreview.hidden = true;
}

function restoreComboImagePreview() {
    clearComboPreview();
    if (editingComboImage) {
        comboImagePreview.src = editingComboImage;
        comboImagePreview.hidden = false;
    }
}

function setCatalogoTabProducto(tab) {
    const esCombos = tab === "combos";
    elemento("distributor-productos-section").hidden = esCombos;
    elemento("distributor-combos-section").hidden = !esCombos;
    elemento("distributor-catalog-title").textContent = esCombos ? "Catálogo de combos" : "Catálogo de productos";
    elemento("product-form-toggle").hidden = esCombos;
    elemento("combo-form-toggle").hidden = !esCombos;
    elemento("distributor-catalog-tab-productos").classList.toggle("is-active", !esCombos);
    elemento("distributor-catalog-tab-productos").setAttribute("aria-pressed", String(!esCombos));
    elemento("distributor-catalog-tab-combos").classList.toggle("is-active", esCombos);
    elemento("distributor-catalog-tab-combos").setAttribute("aria-pressed", String(esCombos));
    if (esCombos) {
        closeProductForm();
    } else {
        closeComboForm();
    }
}

function renderCombos(combos) {
    const termino = normalizarTextoBusqueda(busquedaCombos);
    const ordenados = [...combos]
        .filter(combo =>
            normalizarTextoBusqueda(`${combo?.nombre || ""} ${combo?.descripcion || ""}`).includes(termino)
        )
        .sort((left, right) =>
            String(left?.nombre || "").localeCompare(String(right?.nombre || ""), "es", { sensitivity: "base" })
        );
    comboList.replaceChildren();
    if (ordenados.length === 0) {
        comboList.append(crearElemento("p", "admin-empty", termino
            ? `No se encontraron combos para «${busquedaCombos}».`
            : "Aún no hay combos en el catálogo."));
        return;
    }

    ordenados.forEach(combo => {
        const agotado = Boolean(combo.agotado);
        const card = crearElemento("article", agotado ? "admin-product agotado" : "admin-product");
        const image = document.createElement("img");
        image.src = combo.imagen;
        image.alt = `Imagen de ${combo.nombre}`;
        image.loading = "lazy";
        image.addEventListener("error", () => {
            image.src = "https://placehold.co/300x200/667eea/FFFFFF?text=Combo";
        }, { once: true });

        const details = crearElemento("div", "admin-product-info");
        const productBrand = crearElemento("span", "producto-marca", combo.destacado ? "COMBO · MÁS POPULAR" : "COMBO");
        const productName = crearElemento("h2", "producto-nombre", combo.nombre);
        productName.title = combo.nombre;
        const productRating = crearEstrellasProducto(combo.compras);
        const productPrice = crearElemento("strong", "precio", `$ ${Number(combo.precio).toLocaleString("es-MX")}`);
        details.append(productBrand, productName, productRating, productPrice);
        if (Array.isArray(combo.servicios) && combo.servicios.length > 0) {
            const serviciosLinea = crearElemento("span", "producto-marca", combo.servicios.join(" · "));
            serviciosLinea.style.textTransform = "none";
            serviciosLinea.style.letterSpacing = "0";
            details.append(serviciosLinea);
        }
        if (Number(combo.descuento) > 0) {
            details.append(crearElemento("span", "producto-marca", `Descuento ${Number(combo.descuento)}%`));
        }
        const precioAdmin = Number(combo.precioAdmin);
        if (Number.isFinite(precioAdmin) && precioAdmin > 0) {
            details.append(crearElemento(
                "span",
                "product-admin-price",
                `Precio admin: $ ${precioAdmin.toLocaleString("es-MX")}`
            ));
        }

        const actions = crearElemento("div", "admin-product-actions");
        const editButton = crearElemento("button", "btn-edit");
        editButton.type = "button";
        editButton.innerHTML = pencilIconSvg;
        editButton.dataset.comboEdit = combo.id;
        editButton.setAttribute("aria-label", `Editar combo ${combo.nombre}`);
        editButton.title = "Editar combo";
        const deleteButton = crearElemento("button", "btn-delete");
        deleteButton.type = "button";
        deleteButton.innerHTML = trashIconSvg;
        deleteButton.dataset.comboDelete = combo.id;
        deleteButton.setAttribute("aria-label", `Eliminar combo ${combo.nombre}`);
        deleteButton.title = "Eliminar combo";
        actions.append(editButton, deleteButton);
        details.append(actions);

        const stockButton = crearElemento("button", "btn-agotado", agotado ? "Reactivar combo" : "Marcar como agotado");
        stockButton.type = "button";
        stockButton.dataset.comboToggleAgotado = combo.id;
        stockButton.setAttribute("aria-pressed", agotado ? "true" : "false");
        stockButton.setAttribute("aria-label", agotado
            ? `Reactivar combo ${combo.nombre}`
            : `Marcar como agotado el combo ${combo.nombre}`);
        details.append(stockButton);

        card.append(image, details);
        if (agotado) card.append(crearElemento("span", "producto-agotado-badge", "Agotado"));
        comboList.append(card);
    });
}

async function loadCombos() {
    elemento("combos-status").textContent = "Cargando combos...";
    try {
        const combos = await request("/api/distributor/combos");
        cachedCombos = Array.isArray(combos) ? combos : [];
        renderCombos(cachedCombos);
        elemento("combos-status").textContent = "";
    } catch (error) {
        elemento("combos-status").textContent = error.message;
    }
}

function openComboForm(combo = null) {
    comboForm.reset();
    clearComboPreview();
    editingComboId = combo ? combo.id : null;
    editingComboImage = combo ? combo.imagen : "";
    comboImageInput.required = !combo;
    elemento("combo-form-title").textContent = combo ? "Editar combo" : "Agregar combo";
    elemento("combo-save").textContent = combo ? "Guardar cambios" : "Guardar combo";

    if (combo) {
        elemento("combo-name").value = combo.nombre;
        elemento("combo-description").value = combo.descripcion || "";
        elemento("combo-servicios").value = Array.isArray(combo.servicios) ? combo.servicios.join(", ") : "";
        elemento("combo-descuento").value = Number(combo.descuento) > 0 ? combo.descuento : "";
        elemento("combo-destacado").checked = Boolean(combo.destacado);
        elemento("combo-price").value = combo.precio;
        comboImagePreview.src = combo.imagen;
        comboImagePreview.hidden = false;
        elemento("combo-form-status").textContent = "Si no eliges otra imagen, se conservará la actual.";
    } else {
        elemento("combo-form-status").textContent = "";
    }

    comboForm.hidden = false;
    comboForm.scrollIntoView({ behavior: "smooth", block: "start" });
    elemento("combo-name").focus();
}

function closeComboForm() {
    comboForm.hidden = true;
    comboForm.reset();
    comboImageInput.required = true;
    editingComboId = null;
    editingComboImage = "";
    clearComboPreview();
    elemento("combo-form-status").textContent = "";
}

elemento("distributor-catalog-tab-productos").addEventListener("click", () => setCatalogoTabProducto("productos"));
elemento("distributor-catalog-tab-combos").addEventListener("click", () => setCatalogoTabProducto("combos"));

elemento("combo-search").addEventListener("input", event => {
    busquedaCombos = event.target.value.trim();
    renderCombos(cachedCombos);
});

elemento("combo-form-toggle").addEventListener("click", () => openComboForm());
elemento("combo-form-cancel").addEventListener("click", closeComboForm);

comboImageInput.addEventListener("change", () => {
    const file = comboImageInput.files[0];
    if (!file) {
        restoreComboImagePreview();
        return;
    }
    if (!["image/jpeg", "image/png", "image/webp"].includes(file.type)) {
        comboImageInput.value = "";
        restoreComboImagePreview();
        elemento("combo-form-status").textContent = "Selecciona una imagen JPG, PNG o WebP.";
        return;
    }
    if (file.size > 5 * 1024 * 1024) {
        comboImageInput.value = "";
        restoreComboImagePreview();
        elemento("combo-form-status").textContent = "La imagen no puede superar 5 MB.";
        return;
    }
    clearComboPreview();
    comboPreviewObjectUrl = URL.createObjectURL(file);
    comboImagePreview.src = comboPreviewObjectUrl;
    comboImagePreview.hidden = false;
    elemento("combo-form-status").textContent = `Imagen seleccionada: ${file.name}`;
});

comboForm.addEventListener("submit", async event => {
    event.preventDefault();
    const submitButton = elemento("combo-save");
    submitButton.disabled = true;
    elemento("combo-form-status").textContent = "Guardando combo...";
    const formData = new FormData();
    formData.append("nombre", elemento("combo-name").value.trim());
    formData.append("descripcion", elemento("combo-description").value.trim());
    formData.append("servicios", elemento("combo-servicios").value.trim());
    formData.append("descuento", elemento("combo-descuento").value.trim());
    formData.append("destacado", elemento("combo-destacado").checked ? "true" : "false");
    formData.append("precio", elemento("combo-price").value);
    if (comboImageInput.files[0]) formData.append("image", comboImageInput.files[0]);

    try {
        const url = editingComboId
            ? `/api/distributor/combos/${encodeURIComponent(editingComboId)}`
            : "/api/distributor/combos";
        await request(url, { method: editingComboId ? "PUT" : "POST", body: formData });
        const savedAsEdit = Boolean(editingComboId);
        closeComboForm();
        await loadCombos();
        elemento("combos-status").textContent = savedAsEdit
            ? "Combo actualizado correctamente."
            : "Combo agregado correctamente.";
    } catch (error) {
        elemento("combo-form-status").textContent = error.message;
    } finally {
        submitButton.disabled = false;
    }
});

comboList.addEventListener("click", async event => {
    const button = event.target.closest("button");
    if (!button) return;

    if (button.dataset.comboToggleAgotado) {
        const combo = cachedCombos.find(item => String(item.id) === button.dataset.comboToggleAgotado);
        if (!combo) return;
        button.disabled = true;
        try {
            await request(`/api/distributor/combos/${encodeURIComponent(combo.id)}/agotado`, {
                method: "PATCH",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ agotado: !combo.agotado })
            });
            await loadCombos();
            elemento("combos-status").textContent = combo.agotado
                ? `«${combo.nombre}» está disponible de nuevo.`
                : `«${combo.nombre}» se marcó como agotado.`;
        } catch (error) {
            elemento("combos-status").textContent = error.message;
            button.disabled = false;
        }
        return;
    }

    if (button.dataset.comboEdit) {
        const combo = cachedCombos.find(item => String(item.id) === button.dataset.comboEdit);
        if (!combo) {
            elemento("combos-status").textContent = "No se encontró el combo seleccionado.";
            return;
        }
        openComboForm(combo);
        return;
    }

    if (!button.dataset.comboDelete || !window.confirm("¿Eliminar este combo de la tienda?")) return;
    button.disabled = true;
    try {
        await request(`/api/distributor/combos/${encodeURIComponent(button.dataset.comboDelete)}`, { method: "DELETE" });
        if (String(editingComboId) === button.dataset.comboDelete) closeComboForm();
        await loadCombos();
        elemento("combos-status").textContent = "Combo eliminado.";
    } catch (error) {
        elemento("combos-status").textContent = error.message;
        button.disabled = false;
    }
});

setActiveView("orders");
const cachedDistributorBranding = readCachedBrandingValue(distributorBrandingCacheKey);
if (cachedDistributorBranding) applyDistributorBranding(cachedDistributorBranding);
setTimeout(revealDistributorBrand, 2500);
checkDistributorSession().then(() => {
    if (!distributorDashboardActive) loadPublicDistributorBranding();
});
