import React from 'react';
import { TitleFormatterProvider } from '@docusaurus/theme-common/internal';

// A tab shows only the page name; the home page's title is the product name.
const formatter = ({ title, siteTitle }) => title?.trim() || siteTitle;

export default function ThemeProviderTitleFormatter({ children }) {
  return <TitleFormatterProvider formatter={formatter}>{children}</TitleFormatterProvider>;
}
