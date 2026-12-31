import { useTranslation } from 'react-i18next';
import AppRoutes from './routes';

function App() {
    // Keyed by language: text that components read with i18n.t is redrawn on a switch (FEAT-24).
    const { i18n } = useTranslation();

    return <AppRoutes key={i18n.language} />;
}

export default App;
