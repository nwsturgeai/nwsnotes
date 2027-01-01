import { createContext, useContext } from "react";
import type { Template } from "@nwsnotes/shared";

/** The notebook's templates, for the long editor's insert menu (see Specs/templates.md). */
export const TemplatesContext = createContext<readonly Template[]>([]);

export function useTemplates(): readonly Template[] {
  return useContext(TemplatesContext);
}
