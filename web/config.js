// Where the optional AI explanation lives. Served from the same origin when you run
// `npm start`; the GitHub Pages copy calls the hosted API.
export const API_BASE = globalThis.location?.hostname.endsWith('github.io') ? 'https://pehle-poocho.onrender.com' : '';
