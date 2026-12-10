import type { ReactNode } from 'react';
import { Link } from 'react-router-dom';

export const A = ({ to, children }: { to: string; children: ReactNode }) => (
  <Link to={to} className="text-accent underline">
    {children}
  </Link>
);
export const H = ({ children }: { children: ReactNode }) => <h2 className="pt-2 font-display text-lg font-semibold text-text">{children}</h2>;
export const Steps = ({ items }: { items: ReactNode[] }) => (
  <ol className="list-decimal space-y-1 pl-5">
    {items.map((s, i) => (
      <li key={i}>{s}</li>
    ))}
  </ol>
);

