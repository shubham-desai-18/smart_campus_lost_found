function setAuthMessage(text, isSuccess) {
    const el = document.getElementById('message');
    if (!el) return;
    el.className = `alert show ${isSuccess ? 'alert-success' : 'alert-error'}`;
    el.textContent = text;
}

// Redirect already logged-in users directly to dashboard
(async () => {
    try {
        const res = await fetch('/api/auth/me');
        if (res.ok) {
            const data = await res.json();
            if (data.user) {
                window.location.href = 'dashboard.html';
            }
        }
    } catch (_) {}
})();

// STUDENT REGISTRATION
const registerForm = document.getElementById('registerForm');
if (registerForm) {
    registerForm.addEventListener('submit', async (e) => {
        e.preventDefault();
        const btn = registerForm.querySelector('button[type="submit"]');
        const student = {
            name: document.getElementById('name').value.trim(),
            email: document.getElementById('email').value.trim(),
            password: document.getElementById('password').value
        };

        btn.disabled = true;
        btn.textContent = 'Creating account...';

        try {
            const response = await fetch('/api/auth/register', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify(student)
            });

            const result = await response.json();
            setAuthMessage(result.message, response.ok);

            if (response.ok) {
                registerForm.reset();
                setTimeout(() => {
                    window.location.href = 'login.html';
                }, 1200);
            }
        } catch (error) {
            setAuthMessage('Server connection failed. Please try again.', false);
        } finally {
            btn.disabled = false;
            btn.textContent = 'Create Account';
        }
    });
}

// STUDENT LOGIN
const loginForm = document.getElementById('loginForm');
if (loginForm) {
    loginForm.addEventListener('submit', async (e) => {
        e.preventDefault();
        const btn = loginForm.querySelector('button[type="submit"]');
        const loginData = {
            email: document.getElementById('email').value.trim(),
            password: document.getElementById('password').value
        };

        btn.disabled = true;
        btn.textContent = 'Signing in...';

        try {
            const response = await fetch('/api/auth/login', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify(loginData)
            });

            const result = await response.json();
            setAuthMessage(result.message, response.ok);

            if (response.ok) {
                window.location.href = 'dashboard.html';
            }
        } catch (error) {
            setAuthMessage('Server connection failed. Please try again.', false);
        } finally {
            btn.disabled = false;
            btn.textContent = 'Sign In';
        }
    });
}
