/* ============================================================
   Selector de moneda (COP / USD) con tasa de cambio diaria
   - Guarda la moneda elegida en localStorage
   - Obtiene la tasa USD -> COP del dia y la cachea por fecha
   - Expone formatearPrecioMoneda(valor) para todo el sitio
   ============================================================ */
(function () {
    const STORAGE_KEY = "tienda-moneda";
    const RATE_KEY = "tienda-moneda-tasa-usd";
    const RATE_URL = "https://open.er-api.com/v6/latest/USD";

    let moneda = "COP";
    let tasa = 0; // pesos colombianos por 1 dólar

    function fechaHoy() {
        return new Date().toISOString().slice(0, 10);
    }

    function cargarMonedaGuardada() {
        try {
            moneda = localStorage.getItem(STORAGE_KEY) === "USD" ? "USD" : "COP";
        } catch {
            moneda = "COP";
        }
    }

    function leerTasaGuardada() {
        try {
            const raw = JSON.parse(localStorage.getItem(RATE_KEY) || "null");
            if (raw && raw.fecha === fechaHoy() && Number(raw.cop) > 0) return Number(raw.cop);
        } catch {
            // Sin almacenamiento disponible.
        }
        return 0;
    }

    async function obtenerTasa() {
        const guardada = leerTasaGuardada();
        if (guardada > 0) {
            tasa = guardada;
            return tasa;
        }
        try {
            const respuesta = await fetch(RATE_URL, { cache: "no-store" });
            const datos = await respuesta.json();
            const cop = Number(datos && datos.rates && datos.rates.COP);
            if (cop > 0) {
                tasa = cop;
                try {
                    localStorage.setItem(RATE_KEY, JSON.stringify({ fecha: fechaHoy(), cop }));
                } catch {
                    // Sin almacenamiento disponible.
                }
            }
        } catch {
            // Sin conexión: se mantiene la tasa anterior si existe.
        }
        return tasa;
    }

    function esDolar() {
        return moneda === "USD" && tasa > 0;
    }

    function formatearPrecioMoneda(valorCOP) {
        const numero = Number(valorCOP) || 0;
        if (esDolar()) {
            const dolares = numero / tasa;
            return `US$ ${dolares.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
        }
        return `$ ${numero.toLocaleString("es-MX")}`;
    }

    function actualizarBotonMoneda() {
        const boton = document.getElementById("btn-moneda");
        if (!boton) return;
        boton.textContent = moneda === "USD" ? "💲 USD" : "💲 COP";
        boton.title = moneda === "USD"
            ? "Ver precios en pesos colombianos"
            : "Ver precios en dólares";
        boton.setAttribute("aria-pressed", String(moneda === "USD"));
    }

    function alternarMoneda() {
        moneda = moneda === "USD" ? "COP" : "USD";
        try {
            localStorage.setItem(STORAGE_KEY, moneda);
        } catch {
            // Sin almacenamiento disponible.
        }
        actualizarBotonMoneda();
        window.dispatchEvent(new CustomEvent("moneda-cambio", { detail: { moneda, tasa } }));
    }

    // Promesa que usan los scripts para esperar la tasa antes de pintar precios
    window.MonedaListo = obtenerTasa().then(() => {
        actualizarBotonMoneda();
        return { moneda, tasa };
    });

    window.formatearPrecioMoneda = formatearPrecioMoneda;
    window.monedaActual = () => moneda;

    document.addEventListener("DOMContentLoaded", () => {
        actualizarBotonMoneda();
        document.getElementById("btn-moneda")?.addEventListener("click", alternarMoneda);
    });

    cargarMonedaGuardada();
})();
