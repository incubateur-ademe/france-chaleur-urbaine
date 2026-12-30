import { atom } from 'jotai';

// Keep the address off the URL and out of persistent browser storage.
export const registrationConfirmationAtom = atom<{ email: string; hasScope: boolean } | null>(null);
