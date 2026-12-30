import themeFixtures from '../fixtures/themes.json';
import type { Document } from './index';

export const themes = themeFixtures as {
  id: string;
  name: string;
  description: string;
  document: Document;
}[];
