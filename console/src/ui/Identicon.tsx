// Copyright 2026 CXT2. SPDX-License-Identifier: Apache-2.0
// Auth0's identicons (identicons.dev), in grayscale: one file per concept, drawn on a 48px grid.
const FILES = import.meta.glob('../assets/identicons/*.svg', { eager: true, query: '?url', import: 'default' }) as Record<string, string>;

export const identiconUrl = (name: string) => FILES[`../assets/identicons/${name}.svg`];

export function Identicon({ name, size = 18, className }: { name: string; size?: number; className?: string }) {
  return <img className={className} src={identiconUrl(name)} width={size} height={size} alt="" aria-hidden="true" draggable={false} />;
}

// An icon component for a concept, with the same size prop the console's other icons take
export const identicon = (name: string) => {
  const Icon = ({ size = 18, className }: { size?: number; className?: string; color?: string }) => <Identicon name={name} size={size} className={className} />;
  return Icon;
};
