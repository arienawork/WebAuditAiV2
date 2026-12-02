import { StrictMode } from 'react';
import { renderToString } from 'react-dom/server';
import App from '../WebAuditAiV2';

export function render() {
  return renderToString(
    <StrictMode>
      <App />
    </StrictMode>
  );
}
