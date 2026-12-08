// Grouped by what the reader is doing. Page ids, and so URLs, are unchanged.
const group = (label, items, extra = {}) => ({ type: 'category', label, collapsed: true, items, ...extra });
const section = (icon, label, items, collapsed = true) => group(label, items, { className: `nav-${icon}`, collapsed });

module.exports = {
  docs: [
    section('start', 'Start here', ['introduction', 'get-started/quickstart', 'get-started/first-space', 'get-started/connect-an-agent',
      group('Install', ['installation/overview', 'installation/from-source', 'installation/docker-compose',
        'installation/kubernetes', 'installation/optional-modules'])], false),
    section('concepts', 'Concepts', ['core-concepts/architecture', 'core-concepts/concepts', 'core-concepts/identity-and-access',
      'core-concepts/retrieval', 'core-concepts/guardrails', 'key-features/features']),
    section('guides', 'Guides', [
      group('Knowledge', ['userguide/spaces', 'userguide/connectors', 'userguide/documents', 'userguide/tables', 'userguide/versions']),
      group('Retrieval', ['userguide/search', 'userguide/augment', 'userguide/memory']),
      group('Connect', ['userguide/mcp', 'userguide/rest', 'userguide/a2a', 'userguide/ai-gateways']),
      group('Tutorials', ['tutorials/guard-llm-traffic', 'tutorials/delegated-access', 'tutorials/agent-memory']),
    ]),
    section('operate', 'Operate', ['administrator/console', 'administrator/tokens', 'administrator/identity-provider',
      'administrator/policy', 'administrator/guardrails', 'administrator/limits', 'administrator/storage', 'administrator/observability']),
    section('build', 'Build and extend', ['developers/contributing', 'developers/development', 'developers/plugins',
      'developers/modules', 'developers/conformance']),
    section('reference', 'Reference', ['reference/configuration', 'reference/cli', 'reference/rest-api', 'reference/environment',
      'reference/flags-and-errors', 'reference/specification']),
    section('help', 'Help', ['troubleshooting', 'faq', 'releases']),
  ],
};
