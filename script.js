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

let carrito = [];
let cuentasPago = {};
let comprobantePreviewUrl = null;
let seguimientoPedidoTimer = null;
const comprobanteInput = document.getElementById("comprobante-pago");
const comprobantePreview = document.getElementById("comprobante-preview");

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
        const guardado = JSON.parse(localStorage.getItem("tienda-carrito"));
        if (Array.isArray(guardado)) carrito = guardado;
    } catch {
        carrito = [];
    }
}

function guardarCarrito() {
    localStorage.setItem("tienda-carrito", JSON.stringify(carrito));
}

async function initializeDistributorAccess() {
    const loginLink = document.getElementById("distributor-login-link");
    const welcome = document.getElementById("distributor-welcome");
    const logoutButton = document.getElementById("btn-distributor-logout");
    try {
        const response = await fetch("/api/distributor/session", { credentials: "same-origin" });
        if (!response.ok) throw new Error("No se pudo consultar la sesión de distribuidor.");
        const session = await response.json();
        if (!session.authenticated) return;
        loginLink.hidden = true;
        welcome.textContent = `Distribuidor: ${session.name}`;
        welcome.hidden = false;
        logoutButton.hidden = false;
    } catch (error) {
        console.error(error);
    }

    logoutButton.addEventListener("click", async () => {
        logoutButton.disabled = true;
        try {
            const response = await fetch("/api/distributor/logout", {
                method: "POST",
                credentials: "same-origin"
            });
            if (!response.ok) throw new Error("No se pudo cerrar la sesión de distribuidor.");
            window.location.reload();
        } catch (error) {
            console.error(error);
            logoutButton.disabled = false;
        }
    });
}

function mostrarSeguimientoPedido(pedido) {
    document.getElementById("tracking-id").textContent = `Número de pedido: ${pedido.id}`;
    document.getElementById("tracking-status").textContent = "Pedido recibido. Esperando el texto del administrador...";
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
            document.getElementById("tracking-status").textContent = data.emailStatus === "sent"
                ? "El administrador entregó tu pedido y envió los datos a tu correo. Revisa spam o correo no deseado."
                : "El administrador entregó tu pedido. Los datos también están disponibles aquí, pero no se pudo confirmar el envío por correo.";
            document.getElementById("delivery-text").textContent = data.deliveryText;
            document.getElementById("delivery-response").hidden = false;
            if (seguimientoPedidoTimer) {
                clearInterval(seguimientoPedidoTimer);
                seguimientoPedidoTimer = null;
            }
        } else {
            const emailStatusMessage = {
                sent: "Te enviamos una confirmación a tu correo. Revisa spam o correo no deseado.",
                failed: "No se pudo enviar la confirmación por correo, pero tu pedido sí quedó registrado.",
                not_configured: "El correo de confirmación todavía no está configurado."
            }[data.confirmationEmailStatus] || "";
            document.getElementById("tracking-status").textContent =
                `Pedido recibido. Esperando la entrega del administrador. ${emailStatusMessage}`.trim();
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
function renderProductos() {
    const contenedor = document.getElementById('productos');
    const estado = document.getElementById('products-status');
    estado.textContent = "Cargando productos...";
    fetch('/api/products', { credentials: 'same-origin' })
        .then(async response => {
            if (!response.ok) throw new Error("No se pudieron cargar los productos.");
            return response.json();
        })
        .then(productosRemotos => {
            if (!Array.isArray(productosRemotos) || productosRemotos.length === 0) {
                estado.textContent = "Aún no hay productos disponibles.";
                contenedor.innerHTML = "";
                return;
            }
            productos.splice(0, productos.length, ...productosRemotos);
            pintarProductos(contenedor);
            estado.textContent = "";
        })
        .catch(error => {
            estado.textContent = error.message;
            pintarProductos(contenedor);
        });
}

function pintarProductos(contenedor) {
    contenedor.innerHTML = productos.map(p => `
        <div class="producto">
            <img src="${p.imagen}" alt="${p.nombre}" loading="lazy" onerror="this.src='https://placehold.co/300x200/667eea/FFFFFF?text=Producto'">
            <div class="producto-info">
                <h3>${p.nombre}</h3>
                <p>${p.descripcion}</p>
                <div class="precio">$${p.precio}</div>
                <button class="btn-agregar" onclick="agregarCarrito(${p.id})">
                    Agregar al carrito
                </button>
            </div>
        </div>
    `).join('');
}

// 🛒 Agregar al carrito
function agregarCarrito(id) {
    const producto = productos.find(p => p.id === id);
    const existente = carrito.find(item => item.id === id);
    
    if (existente) {
        existente.cantidad++;
    } else {
        carrito.push({ ...producto, cantidad: 1 });
    }
    
    actualizarCarrito();
    guardarCarrito();
    alert(`✅ ${producto.nombre} agregado al carrito`);
}

// 🗑️ Eliminar del carrito
function eliminarDelCarrito(id) {
    carrito = carrito.filter(item => item.id !== id);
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
        document.getElementById('total-compra').textContent = '0';
        return;
    }
    
    lista.innerHTML = carrito.map(item => `
        <div class="item-carrito">
            <div>
                <strong>${item.nombre}</strong><br>
                <small>$${item.precio} x ${item.cantidad}</small>
            </div>
            <div>
                <strong>$${item.precio * item.cantidad}</strong>
                <button onclick="eliminarDelCarrito(${item.id})">🗑️</button>
            </div>
        </div>
    `).join('');
    
    const total = carrito.reduce((sum, item) => sum + (item.precio * item.cantidad), 0);
    document.getElementById('total-compra').textContent = total;
}

const metodosPago = [
    { id: "nequi", nombre: "Nequi", logoClass: "payment-logo-nequi" },
    { id: "daviplata", nombre: "Daviplata", logoClass: "payment-logo-daviplata" },
    { id: "breb", nombre: "Bre-B", logoClass: "payment-logo-breb" }
];

async function cargarCuentasPago() {
    const contenedor = document.getElementById("metodos-pago");
    contenedor.replaceChildren(document.createTextNode("Cargando cuentas de pago..."));
    try {
        const response = await fetch("/api/payment-accounts");
        const data = await response.json();
        if (!response.ok) throw new Error(data.error || "No se pudieron cargar las cuentas de pago.");
        cuentasPago = data;
        const whatsappNumber = String(cuentasPago.whatsapp || "").trim();
        if (/^[0-9]{8,15}$/.test(whatsappNumber)) {
            document.querySelector(".btn-whatsapp").href = `https://wa.me/${whatsappNumber}`;
        }
        contenedor.replaceChildren();

        const metodosPagoDisponibles = [
            ...metodosPago.map(metodo => ({
                ...metodo,
                nombre: String(cuentasPago[`${metodo.id}Nombre`] || metodo.nombre).trim() || metodo.nombre,
                cuenta: cuentasPago[metodo.id]
            })),
            ...(Array.isArray(cuentasPago.metodosAdicionales) ? cuentasPago.metodosAdicionales.map(metodo => ({
                id: metodo.id,
                nombre: metodo.nombre,
                cuenta: metodo.cuenta,
                logoClass: "payment-logo-extra"
            })) : [])
        ];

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
            aviso.textContent = "El administrador aún no ha configurado las cuentas de pago.";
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
        formData.append("productos", JSON.stringify(carrito.map(item => ({ id: item.id, cantidad: item.cantidad }))));
        formData.append("comprobante", comprobanteInput.files[0]);
        const response = await fetch("/api/orders", {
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
            token: data.trackingToken,
            confirmationEmailStatus: data.confirmationEmailStatus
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
        document.getElementById("modal-estado-pedido").classList.add("oculto");
    }
});

document.getElementById("order-form").addEventListener("submit", enviarPedido);

cargarCarrito();
actualizarCarrito();

// 🚀 Inicializar
renderProductos();
cargarCuentasPago();
initializeDistributorAccess();