import { createContext, useCallback, useContext, useState, ReactNode } from 'react';
import CustomAlert from '../components/CustomAlert';

type AlertType = 'success' | 'error' | 'info';

type AlertOptions = {
  type?: AlertType;
  title: string;
  message?: string;
  onClose?: () => void;
};

type AlertContextValue = {
  showAlert: (opts: AlertOptions) => void;
};

const AlertContext = createContext<AlertContextValue>({ showAlert: () => {} });

export function useAlert() {
  return useContext(AlertContext);
}

export function AlertProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState<AlertOptions & { visible: boolean }>({
    visible: false,
    type: 'info',
    title: '',
  });

  const showAlert = useCallback((opts: AlertOptions) => {
    setState({ ...opts, type: opts.type ?? 'info', visible: true });
  }, []);

  const handleClose = useCallback(() => {
    setState((s) => ({ ...s, visible: false }));
    const cb = state.onClose;
    if (cb) setTimeout(cb, 200);
  }, [state.onClose]);

  return (
    <AlertContext.Provider value={{ showAlert }}>
      {children}
      <CustomAlert
        visible={state.visible}
        type={state.type ?? 'info'}
        title={state.title}
        message={state.message}
        onClose={handleClose}
      />
    </AlertContext.Provider>
  );
}
