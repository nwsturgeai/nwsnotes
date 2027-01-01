/* The names in the menu for inserting a template into a long note's typed details (see useTemplateMenu). */
import type { TemplateMenuState } from "./useTemplateMenu";
import "./TemplateMenu.css";

export function TemplateMenu({ menu }: { menu: TemplateMenuState }) {
  const { open } = menu;
  if (!open) return null;
  return (
    <div
      ref={menu.ref}
      className="template-menu"
      role="listbox"
      aria-label="Templates"
      style={menu.place ?? { visibility: "hidden" }}
      // The text box keeps the focus (and a phone its keyboard), so choosing is an edit of it.
      onMouseDown={(event) => event.preventDefault()}
    >
      {menu.templates.map((template, index) => (
        <div
          key={template.id}
          role="option"
          aria-selected={index === open.active}
          className={index === open.active ? "template-menu-item active" : "template-menu-item"}
          onMouseEnter={() => menu.pickOut(index)}
          onClick={() => menu.choose(template)}
        >
          {template.name}
        </div>
      ))}
    </div>
  );
}
