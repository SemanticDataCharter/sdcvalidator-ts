# Changelog

## [Unreleased]

## [4.2.2] - 2026-12-09

### Fixed
- Recovery no longer places an ExceptionalValue where the schema refuses one. An error on a cluster (an assertion that
  requires a member, for one) has a cluster or the record as the parent an ExceptionalValue would go in; recovery used
  to insert an INV there and report the record recovered. Such an error is now unrecoverable. Matches sdcvalidator
  4.7.1; the conformance suite moves to v4.7.1, whose `halvorsen-torvale-order/m-assertion` expects the refusal.

## [4.2.1] - 2026-12-05

The 4.2.0 changes below, published. The v4.2.0 tag's release stopped before publishing, because its release
workflow still ran the sdcvalidator 4.6.3 conformance suite; 4.2.0 is not on npm.

### Fixed

- The release workflow runs the sdcvalidator 4.7.0 conformance suite, the same one as the tests, and a test
  requires the two workflows to pin the same suite.

## [4.2.0] - 2026-12-05

### Changed

- **Recovery places each ExceptionalValue on the element the error is about.** Paths carry no
  position indexes, so same-named siblings (repeated `ReferenceRange` elements) share a path;
  recovery now locates the element the validator reported rather than the first match for the path,
  so a failure in the second sibling is recovered in the second.
- **Recovery accounts for every error in a value.** A value failing in more than one element gets
  one ExceptionalValue covering them all (`INV` when their codes differ); `Recovery.paths` lists every
  failing element (`path` stays the first). Every error is in a recovery's `paths` or in
  `unrecoverable`; a count that disagrees refuses the record.
- `findByPath` honours a position index (`name[2]`) and returns undefined for a step that matches
  more than one element, instead of taking the first.
- The conformance suite (sdcvalidator 4.7.0, 167 cases) is met, including the new
  `m-two-in-one-value` and `m-repeat-second` cases.

## [4.1.0] - 2026-11-09

### Added

- **The schema reader is exported**, for tools that generate from a published model (the governed
  data kits): `Schema`, its types (`ElementDecl`, `Particle`, `ComplexType`, `SimpleType`, `Facets`,
  `Assertion`, `TypeDef`), `xsdRegex`, and the XML helpers `childElements`, `clarkName`, `SDC4_NS`
  and `XSD_NS`. It is the same reader the validator uses, so a generator and the validator read a
  model alike.
- `ComplexType.appinfo`: the content of a type's own `xsd:annotation/xsd:appinfo`. In an SDC4 model
  that is the component's `rdf:Description`: its label, its reference-model type and its semantic
  links.
- `ComplexType.base`: the type a derivation restricts or extends, as a Clark name.
- Tests: every component of the eight conformance-suite models carries its annotation and label and
  restricts a reference-model type (adapters, structural wrappers, carry no description).

### Changed

- A release skips the npm publish for a version already on npm, so a failed release can be re-run
  and still reach the MCP registry.
- Before registering with the MCP registry, a release waits up to 10 minutes for npm to serve the
  new version, rather than giving up after 2.5.

### Unchanged

- Validation and recovery: all 151 conformance cases give the same results.

## [4.0.1] - 2026-11-01

### Fixed

- `server.json`'s description fits the MCP registry's 100-character limit, so 4.0.0 can be
  registered; a test now checks the limit before a tag publishes. A manual `MCP registry` workflow
  publishes `server.json` for a version already on npm.

### Changed

- Releases publish to npm through trusted publishing (GitHub OIDC); no npm token is stored.

## [4.0.0] - 2026-11-01

### Added

- **`SDC4Validator`**: validates Governed Data Records against SDC4 models (the XSD 1.1 subset SDC
  schemas use) and recovers semantic errors with ExceptionalValues, as sdcvalidator does.
- Conforms to sdcvalidator 4.6.3: passes all 151 cases of its conformance suite, including the
  length, range, pattern and assertion cases 4.6.3 added. CI runs that release's suite, pinned by tag.
- ExceptionalValue codes as sdcvalidator 4.6.3 maps them: `OTH` for enumerations, `INV` for every other
  facet, fixed values and assertions, `NA` for stray character data.
- **An MCP server** (`npx sdcvalidator-ts mcp`): `validate_instance`, `validate_and_report`,
  `recover_instance` and `check_schema_compliance`, over JSON-RPC 2.0 on stdio, as sdcvalidator's
  own server is built. Registered as `io.github.SemanticDataCharter/sdcvalidator-ts`.
- Runs in Node, Deno and browsers: the same results in Node 24, Deno (Supabase Edge Runtime 1.77.8)
  and Chromium 152 (checked 2026-10-31; CI runs the suite on Node 20, 22 and 24).

### Not yet covered by the suite

Lists, minLength and exclusive-range facets: the suite's models give no case for them. Those paths
are implemented but not yet compared against the reference.
