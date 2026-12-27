import { browserStorage } from '~/lib/browser-storage/browser-storage-instance';

const SIGNED_IN_PERSON_KEY = 'publyapp:signed-in-person';

/** The person last answered by the server in any tab. Only a hint to ask again. */
export const readSignedInPerson = (): string | null =>
	browserStorage.get(SIGNED_IN_PERSON_KEY);

export const writeSignedInPerson = (personId: string): void => {
	browserStorage.set(SIGNED_IN_PERSON_KEY, personId);
};

export const forgetSignedInPerson = (): void => {
	browserStorage.remove(SIGNED_IN_PERSON_KEY);
};
