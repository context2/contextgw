// One sidebar, grouped by area; only the area you are reading is open. Page ids, and so URLs, are unchanged.
const group = (label, items, extra = {}) => ({ type: 'category', label, collapsed: true, items, ...extra });
const landing = (label, description, slug) => ({ type: 'generated-index', title: label, description, slug });
const area = (label, description, slug, items) => group(label, items, { link: landing(label, description, slug) });

module.exports = {
  docs: [
  area('Get started', 'Install the gateway, create a space and connect your first agent.', '/get-started', [
    'introduction', 'get-started/quickstart', 'get-started/first-space', 'get-started/connect-an-agent',
    group('Install', ['installation/overview', 'installation/from-source', 'installation/docker-compose',
      'installation/kubernetes', 'installation/kubernetes-traefik', 'installation/optional-modules']),
  ]),
  area('Concepts', 'How the gateway decides what an agent sees.', '/concepts', [
    'core-concepts/architecture', 'core-concepts/concepts', 'core-concepts/identity-and-access',
    'core-concepts/retrieval', 'core-concepts/guardrails', 'key-features/features',
  ]),
  area('Guides', 'Fill spaces, search them and connect clients.', '/guides', [
    group('Knowledge', ['userguide/spaces', 'userguide/connectors', 'userguide/documents', 'userguide/tables', 'userguide/versions']),
    group('Retrieval', ['userguide/search', 'userguide/augment', 'userguide/memory']),
    group('Connect', ['userguide/mcp', 'userguide/rest', 'userguide/a2a', 'userguide/ai-gateways']),
    group('Tutorials', ['tutorials/guard-llm-traffic', 'tutorials/delegated-access', 'tutorials/agent-memory']),
  ]),
  area('Operate', 'Run the gateway for your organisation.', '/operate', [
    'administrator/console', 'administrator/tokens', 'administrator/identity-provider', 'administrator/policy',
    'administrator/guardrails', 'administrator/limits', 'administrator/storage', 'administrator/intelligence', 'administrator/organizations', 'administrator/control-plane', 'administrator/observability',
    'troubleshooting', 'faq',
  ]),
  area('Build and extend', 'Write plugins and modules, or implement the standard.', '/build', [
    'developers/contributing', 'developers/development', 'developers/plugins', 'developers/modules', 'developers/conformance',
  ]),
  area('Reference', 'Every option, command and endpoint.', '/reference', [
    'reference/configuration', 'reference/cli', 'reference/rest-api', 'reference/environment',
    'reference/flags-and-errors', 'reference/specification', 'releases',
  ]),
  ],
};
