import React from 'react';
import { createRoot } from 'react-dom/client';
import GuidedApp from './GuidedApp';

createRoot(document.getElementById('root')!).render(<React.StrictMode><GuidedApp /></React.StrictMode>);
