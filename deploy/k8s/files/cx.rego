# The policy bundled with Context Gateway. cx checks each space's grants first; this policy can only narrow them.
# Input: {"agent", "user", "groups", "space", "action"}, plus "trust" for spaces not marked internal. Add deny rules here; data.json holds the lists they use.
package cx

import rego.v1

default allow := false

allow if not denied

denied if input.agent in object.get(data, ["cx", "blocked_agents"], [])

denied if {
	input.action == "write"
	input.space in object.get(data, ["cx", "read_only_spaces"], [])
}
