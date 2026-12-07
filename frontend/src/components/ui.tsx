import type { ReactNode } from "react";
import { ChevronIcon } from "./icons";

/** Kopf einer Ansicht: großer Titel, graue Zeile darunter, rechts kleine Knöpfe. */
export function PageHead({ title, sub, children }: { title: string; sub?: ReactNode; children?: ReactNode }) {
  return (
    <header className="page-head">
      <div>
        <h1>{title}</h1>
        {sub && <p className="sub">{sub}</p>}
      </div>
      {children && <div className="page-actions">{children}</div>}
    </header>
  );
}

type SectionProps = { title: string; children: ReactNode; href?: string; actions?: ReactNode; className?: string };

/**
 * Ein Abschnitt mit kleiner grauer Überschrift, ohne Kasten; mit `href` führt sie weiter,
 * `actions` sind kleine Knöpfe rechts daneben.
 */
export function Section({ title, children, href, actions, className }: SectionProps) {
  return (
    <section className={className ? `section ${className}` : "section"} aria-label={title}>
      <div className="section-head">
        <h2>
          {href ? (
            <a href={href}>
              {title}
              <ChevronIcon size={13} />
            </a>
          ) : (
            title
          )}
        </h2>
        {actions}
      </div>
      {children}
    </section>
  );
}

export function Problem({ children }: { children: ReactNode }) {
  return <p className="problem">{children}</p>;
}

export function Loading({ text }: { text: string }) {
  return (
    <p className="sub" role="status">
      {text}
    </p>
  );
}
