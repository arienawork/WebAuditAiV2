import { StrictMode } from 'react';
import { createRoot, hydrateRoot } from 'react-dom/client';
import './index.css';
import App from '../WebAuditAiV2';

const container = document.getElementById('root')!;
const app = (
  <StrictMode>
    <App />
  </StrictMode>
);

if (container.innerHTML.trim() && !container.innerHTML.includes('<!--app-html-->')) {
  hydrateRoot(container, app);
} else {
  createRoot(container).render(app);
}
