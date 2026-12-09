import React from 'react';
import Mermaid from '@theme-original/Mermaid';
import Diagram from '@site/src/components/Diagram';

// The specification is copied from CXI.md, which keeps its Mermaid source so GitHub can render it.
// On the site, its diagram is drawn like the others.
export default function SiteMermaid(props) {
  return props.value.includes('CXI provider') ? <Diagram name="cxi" /> : <Mermaid {...props} />;
}
