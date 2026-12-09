import React from 'react';
import { Redirect } from '@docusaurus/router';
import useBaseUrl from '@docusaurus/useBaseUrl';

// This page moved into the Marketplace.
export default function Moved() {
  return <Redirect to={useBaseUrl('/marketplace')} />;
}
