import { createRoot } from 'react-dom/client';
import '@fontsource-variable/bricolage-grotesque/wdth.css';
import '@fontsource-variable/instrument-sans/index.css';
import 'prosemirror-view/style/prosemirror.css';
import './styles.css';
import App from './Login.jsx';

createRoot(document.getElementById('root')).render(<App />);
