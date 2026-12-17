import { ExpoSecureStoreAdapter } from './expo-secure-store-adapter';
import type { ISecureStorage } from './secure-storage.types';

export const secureStorage: ISecureStorage = new ExpoSecureStoreAdapter();
