const group = (label, items, collapsed = true) => ({ type: 'category', label, collapsed, items });

module.exports = {
  docs: [
    'introduction',
    group('Core Concepts', ['core-concepts/architecture', 'core-concepts/concepts', 'core-concepts/identity-and-access',
      'core-concepts/retrieval', 'core-concepts/guardrails'], false),
    'key-features/features',
    group('Get Started', ['get-started/quickstart', 'get-started/first-space', 'get-started/connect-an-agent'], false),
    group('Installation', ['installation/overview', 'installation/from-source', 'installation/docker-compose',
      'installation/kubernetes', 'installation/optional-modules']),
    group('Tutorials', ['tutorials/guard-llm-traffic', 'tutorials/delegated-access', 'tutorials/agent-memory']),
    group('User Guide', [
      group('Knowledge', ['userguide/spaces', 'userguide/connectors', 'userguide/documents', 'userguide/tables',
        'userguide/versions']),
      group('Retrieval', ['userguide/search', 'userguide/augment', 'userguide/memory']),
      group('Integrations', ['userguide/mcp', 'userguide/rest', 'userguide/a2a', 'userguide/ai-gateways']),
    ]),
    group('Administrator Guide', ['administrator/tokens', 'administrator/identity-provider', 'administrator/policy',
      'administrator/guardrails', 'administrator/limits', 'administrator/storage', 'administrator/observability',
      'administrator/console']),
    group('Developer Guide', ['developers/contributing', 'developers/development', 'developers/plugins',
      'developers/conformance']),
    group('Reference', ['reference/configuration', 'reference/cli', 'reference/rest-api', 'reference/environment',
      'reference/flags-and-errors', 'reference/specification']),
    group('Research', ['research/paper'], false),
    'troubleshooting',
    'faq',
    'releases',
  ],
};
