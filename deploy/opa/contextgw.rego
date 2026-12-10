# The policy bundled with Context Gateway. The gateway checks each space's grants first; this policy can only narrow them.
# Input: {"agent", "user", "groups", "space", "action"}, plus "trust" for spaces not marked internal. Add deny rules here; data.json holds the lists they use.
package contextgw

import rego.v1

default allow := false

allow if not denied

denied if input.agent in data.contextgw.blocked_agents

denied if {
	input.action == "write"
	input.space in data.contextgw.read_only_spaces
}
