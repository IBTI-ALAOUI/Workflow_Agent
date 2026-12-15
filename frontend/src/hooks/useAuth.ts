interface User {
    id: string;
    email: string;
}

let _user: User | null = null;
let _token: string | null = localStorage.getItem('token');

try {
    const stored = localStorage.getItem('user');
    if (stored) _user = JSON.parse(stored);
} catch { }

export function getStoredUser(): User | null {
    return _user;
}

export function getStoredToken(): string | null {
    return _token;
}

export function setAuth(user: User, token: string) {
    _user = user;
    _token = token;
    localStorage.setItem('token', token);
    localStorage.setItem('user', JSON.stringify(user));
}

export function logout() {
    _user = null;
    _token = null;
    localStorage.removeItem('token');
    localStorage.removeItem('user');
}

export function isAuthenticated(): boolean {
    return !!localStorage.getItem('token');
}
