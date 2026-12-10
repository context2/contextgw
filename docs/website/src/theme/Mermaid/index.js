import React from 'react';
import Mermaid from '@theme-original/Mermaid';
import Diagram from '@site/src/components/Diagram';

// The specification is copied from CXI.md (Mermaid, for GitHub); on the site it is drawn like the other diagrams.
export default function SiteMermaid(props) {
  return props.value.includes('CXI provider') ? <Diagram name="cxi" /> : <Mermaid {...props} />;
}
