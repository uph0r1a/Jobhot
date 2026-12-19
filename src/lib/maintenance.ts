// "The service is down" (UI-14). The proxy answers 503 with a static page while maintenance mode is on (DEP-10), and the API answers 503 when it cannot serve. A page that is
// already open learns it from the first 503 of any request: api.ts calls announceMaintenance(), the gate in AppProviders shows the maintenance screen and checks again.
import { useSyncExternalStore } from 'react';

let down = false;
const listeners = new Set<() => void>();

const set = (value: boolean) => {
    if (down === value) return;
    down = value;
    listeners.forEach((listener) => listener());
};

export const announceMaintenance = (): void => set(true);
export const clearMaintenance = (): void => set(false);
export const isInMaintenance = (): boolean => down;

export const useMaintenance = (): boolean =>
    useSyncExternalStore(
        (listener) => {
            listeners.add(listener);
            return () => {
                listeners.delete(listener);
            };
        },
        () => down,
        () => down,
    );
