export type HomeMode = 'discovery' | 'hub' | 'library';
export type MediaFilter = 'all' | 'image' | 'video';
export type Density = 'cozy' | 'normal' | 'compact';
export type BoardStyle = 'dynamic' | 'polaroid' | 'seamless';
export type MainTab = 'discovery' | 'reel' | 'hub' | 'favorites' | 'settings';

declare global {
  interface Window {
    musewallDesktop?: {
      isElectron: boolean;
      setTheme: (theme: 'dark' | 'light') => void;
    };
  }
}
export type LibraryViewTab = 'random' | 'reel' | 'folders' | 'newest' | 'name';

export interface LibraryConfig {
  id: string;
  name: string;
  path: string;
  weight: number;
  accent: string;
  description: string;
  icon: string;
}

export interface LibraryInfo extends LibraryConfig {
  isAuto?: boolean;
  itemCount: number;
  folderCount: number;
  effectivePercent: number;
  coverIds: string[];
}

export interface PresetConfig {
  id: string;
  name: string;
  description: string;
  weights: Record<string, number>;
}

export interface AppConfig {
  port: number;
  rootDir: string;
  ignoreDirs: string[];
  homeMode: HomeMode;
  pinnedLibraryId: string;
  equalizeSubfolders: boolean;
  activePreset: string;
  libraries: LibraryConfig[];
  presets: PresetConfig[];
}

export interface MediaItem {
  id: string;
  libraryId: string;
  relPath: string;
  folderPath: string;
  folderName: string;
  fileName: string;
  type: 'image' | 'video';
  size: number;
  mtimeMs: number;
  width: number;
  height: number;
  isFavorite: boolean;
}

export interface FolderCard {
  name: string;
  path: string;
  itemCount: number;
  coverIds: string[];
  latestMtime: number;
}

export interface NetworkUrls {
  local: string;
  tailscale: string[];
  lan: string[];
}

export interface BootstrapResponse {
  config: AppConfig;
  libraries: LibraryInfo[];
  totalItems: number;
  favoritesCount: number;
  networkUrls: NetworkUrls;
  scanning: boolean;
  scanDurationMs: number;
  scannedAt: number;
}

export interface FeedResponse {
  items: MediaItem[];
  total: number;
  hasMore: boolean;
  seed: number;
}

export interface FoldersResponse {
  libraryId: string;
  prefix: string;
  folders: FolderCard[];
  directItems: MediaItem[];
}

export interface FolderItemsResponse {
  libraryId: string;
  folderPath: string;
  folderName: string;
  items: MediaItem[];
}
