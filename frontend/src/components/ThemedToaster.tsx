import { Toaster } from 'sonner';
import { useTheme } from '../hooks/useTheme';

export default function ThemedToaster() {
    const { theme } = useTheme();
    return <Toaster position="top-right" richColors theme={theme} toastOptions={{ className: 'font-sans' }} />;
}
