const loginForm = document.getElementById("login-form");
const loginStatus = document.getElementById("login-status");

async function checkDistributorSession() {
    try {
        const response = await fetch("/api/distributor/session", { credentials: "same-origin" });
        if (!response.ok) throw new Error("No se pudo comprobar el acceso.");
        const session = await response.json();
        if (session.authenticated) window.location.replace("/");
    } catch (error) {
        loginStatus.textContent = error.message;
    }
}

loginForm.addEventListener("submit", async event => {
    event.preventDefault();
    const submitButton = loginForm.querySelector('button[type="submit"]');
    submitButton.disabled = true;
    loginStatus.textContent = "Verificando acceso...";

    try {
        const response = await fetch("/api/distributor/login", {
            method: "POST",
            credentials: "same-origin",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
                email: document.getElementById("distributor-email").value.trim(),
                password: document.getElementById("distributor-password").value
            })
        });
        const result = await response.json();
        if (!response.ok) throw new Error(result.error || "No se pudo iniciar sesión.");
        document.getElementById("distributor-password").value = "";
        window.location.replace("/");
    } catch (error) {
        loginStatus.textContent = error.message;
        submitButton.disabled = false;
    }
});

checkDistributorSession();
