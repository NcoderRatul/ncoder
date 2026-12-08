import { create } from "zustand";
import { persist } from "zustand/middleware";
import { nanoid } from "nanoid";

export type AnnotationColor = "yellow" | "blue" | "green";

export interface PdfAnnotation {
  id: string;
  docName: string;
  page: number;
  quote: string;
  note: string;
  color: AnnotationColor;
  createdAt: number;
}

interface PdfState {
  isOpen: boolean;
  annotations: PdfAnnotation[];
  setOpen: (open: boolean) => void;
  toggleOpen: () => void;
  addAnnotation: (
    item: Omit<PdfAnnotation, "id" | "createdAt">,
  ) => PdfAnnotation;
  updateAnnotationNote: (id: string, note: string) => void;
  removeAnnotation: (id: string) => void;
  clearDocumentAnnotations: (docName: string) => void;
}

export const usePdfStore = create<PdfState>()(
  persist(
    (set, get) => ({
      isOpen: false,
      annotations: [],

      setOpen(open) {
        set({ isOpen: open });
      },

      toggleOpen() {
        set((state) => ({ isOpen: !state.isOpen }));
      },

      addAnnotation(item) {
        const entry: PdfAnnotation = {
          ...item,
          id: nanoid(),
          createdAt: Date.now(),
        };
        set((state) => ({
          annotations: [entry, ...state.annotations],
        }));
        return entry;
      },

      updateAnnotationNote(id, note) {
        set((state) => ({
          annotations: state.annotations.map((a) =>
            a.id === id ? { ...a, note } : a,
          ),
        }));
      },

      removeAnnotation(id) {
        set((state) => ({
          annotations: state.annotations.filter((a) => a.id !== id),
        }));
      },

      clearDocumentAnnotations(docName) {
        set((state) => ({
          annotations: state.annotations.filter((a) => a.docName !== docName),
        }));
      },
    }),
    {
      name: "ncoder-pdf-annotations",
      partialize: (state) => ({ annotations: state.annotations }),
    },
  ),
);
