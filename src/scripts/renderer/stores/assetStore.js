import { create } from 'zustand';


export const useAssetStore = create((set) => ({
  assets: [],
  setAssets: (assets) => set({ assets }),
  assetManagerOpen: false,
  toggleAssetManager: () => set((s) => ({ assetManagerOpen: !s.assetManagerOpen })),
  setAssetManagerOpen: (open) => set({ assetManagerOpen: open }),
}));
