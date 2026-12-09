# Console Plugin RBAC

Every permission check in the plugin UI is listed below. All checks use the Kubernetes `SelfSubjectAccessReview` API via the console SDK.

## Overview page

Checks `list` and `create` on each resource type. Checks run against the active namespace. When all-namespaces is selected, checks are cluster-scoped and create actions are disabled.

| Resource | Group | Verb | UI effect |
|-|-|-|-|
| `gateways` | `gateway.networking.k8s.io` | `list` | Shows Gateway traffic card. "Access Denied" if denied. |
| `gateways` | `gateway.networking.k8s.io` | `create` | Enables "Create Gateway" button. Disabled with tooltip if denied. |
| `httproutes` | `gateway.networking.k8s.io` | `list` | Shows HTTPRoutes card. "Access Denied" if denied. |
| `httproutes` | `gateway.networking.k8s.io` | `create` | Enables "Create HTTPRoute" button. Disabled with tooltip if denied. |
| `authpolicies` | `kuadrant.io` | `list` | Shows Policies card (needs at least one policy type). "Access Denied" if all denied. |
| `ratelimitpolicies` | `kuadrant.io` | `list` | Same as above. |
| `dnspolicies` | `kuadrant.io` | `list` | Same as above. |
| `tlspolicies` | `kuadrant.io` | `list` | Same as above. |
| `tokenratelimitpolicies` | `kuadrant.io` | `list` | Same as above. |
| `oidcpolicies` | `extensions.kuadrant.io` | `list` | Same as above. |
| `planpolicies` | `extensions.kuadrant.io` | `list` | Same as above. |
| Each policy type | respective group | `create` | Enables that policy in the "Create Policy" dropdown. Disabled with tooltip if denied. |

When all-namespaces is selected, the page first checks `list` on `gateways` cluster-wide. If that check fails it redirects to `/kuadrant/overview/ns/default`, because the namespace bar reports `#ALL_NS#` on this route. Namespace-scoped users (with Roles, not ClusterRoles) will see "Access Denied" on `default` and must switch to their own namespace before the cards resolve. Only the gateway check drives the redirect: policy cards run their own permission checks, and the gateway health card is not RBAC gated.

## Policies page

| Resource | Group | Verb | UI effect |
|-|-|-|-|
| Each policy type | respective group | `list` | "All Policies" tab filters the resource out. Individual policy tabs are always visible in admin perspective; tab content shows "You do not have permission to view this resource" if denied. If all denied, shows "You do not have permission to view Policies". |
| Each policy type | respective group | `create` | Enables that policy in the "Create Policy" dropdown. Disabled with tooltip if denied. If no create on any type, the entire dropdown is disabled. |

DNS and TLS policy tabs are hidden in the developer perspective regardless of permissions. In admin perspective, tabs are always visible but content is RBAC-gated.

## Resource list (kebab menu)

The kebab menu on each resource row checks `update` and `delete`:

| Resource | Verb | UI effect |
|-|-|-|
| The resource's own type | `update` | Enables "Edit" action. Disabled with tooltip if denied. |
| The resource's own type | `delete` | Enables "Delete" action. Disabled with tooltip if denied. |

## MCP Overview page

Checks `list` and `create` on each MCP-related resource type. Checks run against the active namespace. When all-namespaces is selected, checks are cluster-scoped and create actions are disabled.

| Resource | Group | Verb | UI effect |
|-|-|-|-|
| `mcpgatewayextensions` | `mcp.kuadrant.io` | `list` | Shows MCP Gateway Extensions table. "Access Denied" if denied. |
| `mcpgatewayextensions` | `mcp.kuadrant.io` | `create` | Enables "Create extension" button. Disabled with tooltip if denied. |
| `mcpserverregistrations` | `mcp.kuadrant.io` | `list` | Shows MCP Servers table. "Access Denied" if denied. |
| `mcpserverregistrations` | `mcp.kuadrant.io` | `create` | Enables "Internal" option in "Register MCP Server" dropdown. Disabled with tooltip if denied. |
| `referencegrants` | `gateway.networking.k8s.io` | `list` | Shows Reference Grants table. "Access Denied" if denied. |
| `referencegrants` | `gateway.networking.k8s.io` | `create` | Enables "Create reference grant" button. Disabled with tooltip if denied. |
| `authpolicies` | `kuadrant.io` | `list` | Shows Policies table (needs at least one policy type). "Access Denied" if all denied. |
| `ratelimitpolicies` | `kuadrant.io` | `list` | Same as above. |
| `dnspolicies` | `kuadrant.io` | `list` | Same as above. |
| `tlspolicies` | `kuadrant.io` | `list` | Same as above. |
| Each policy type | respective group | `create` | Enables that policy in the "Create policy" dropdown. Disabled with tooltip if denied. |

The summary cards (MCP Gateways and MCP Servers) are always visible. They watch Gateway, MCPGatewayExtension, and MCPServerRegistration resources to compute health and status counts.

## Policy Topology page

| Resource | Group | Verb | UI effect |
|-|-|-|-|
| `configmaps` (name: `topology`) | core (`""`) | `get` | Shows topology view. "You do not have permission to view Policy Topology" if denied. |

The ConfigMap is in the namespace where the Kuadrant resource is created (typically `kuadrant-system`).

```yaml
apiVersion: rbac.authorization.k8s.io/v1
kind: Role
metadata:
  name: kuadrant-topology-viewer
  namespace: <kuadrant-operator-namespace>
rules:
- apiGroups: [""]
  resources: ["configmaps"]
  resourceNames: ["topology"]
  verbs: ["get"]
```

## Gateway / HTTPRoute detail tabs

The Policies tab on a Gateway or HTTPRoute detail page requires `get` on that specific resource. Access is enforced by the OpenShift console SDK.

## Policy creation pages

All creation pages require `create` on the relevant policy type. Edit mode additionally requires `get` and `update`.

The DNS and TLS creation forms list Gateways for selection, so `list` on `gateways.gateway.networking.k8s.io` is also needed.

The TLS creation form lists ClusterIssuers, which requires a ClusterRole:

```yaml
apiVersion: rbac.authorization.k8s.io/v1
kind: ClusterRole
metadata:
  name: kuadrant-clusterissuer-viewer
rules:
- apiGroups: ["cert-manager.io"]
  resources: ["clusterissuers"]
  verbs: ["list", "get"]
```

## Suggested roles

### App team (namespace-scoped: HTTPRoutes + route-level policies)

```yaml
apiVersion: rbac.authorization.k8s.io/v1
kind: Role
metadata:
  name: kuadrant-app-team
  namespace: <namespace>
rules:
- apiGroups: ["kuadrant.io"]
  resources: ["authpolicies", "ratelimitpolicies"]
  verbs: ["get", "list", "create", "update", "patch", "delete"]
- apiGroups: ["gateway.networking.k8s.io"]
  resources: ["httproutes"]
  verbs: ["get", "list", "create", "update", "patch", "delete"]
- apiGroups: ["gateway.networking.k8s.io"]
  resources: ["gateways"]
  verbs: ["get", "list"]
```

Note: this role grants access on the Policies page, and on the Overview page once `<namespace>` is selected. The all-namespaces overview redirects these users to `/kuadrant/overview/ns/default`, so they need to switch to `<namespace>` before the cards resolve (see known limitations).

### Platform engineer (full access across cluster)

```yaml
apiVersion: rbac.authorization.k8s.io/v1
kind: ClusterRole
metadata:
  name: kuadrant-platform-engineer
rules:
- apiGroups: ["kuadrant.io"]
  resources: ["authpolicies", "ratelimitpolicies", "dnspolicies", "tlspolicies"]
  verbs: ["get", "list", "create", "update", "patch", "delete"]
- apiGroups: ["gateway.networking.k8s.io"]
  resources: ["gateways", "httproutes", "referencegrants"]
  verbs: ["get", "list", "create", "update", "patch", "delete"]
- apiGroups: ["mcp.kuadrant.io"]
  resources: ["mcpgatewayextensions", "mcpserverregistrations"]
  verbs: ["get", "list", "create", "update", "patch", "delete"]
- apiGroups: ["cert-manager.io"]
  resources: ["clusterissuers", "issuers"]
  verbs: ["get", "list"]
```

To grant topology access, add a RoleBinding in the Kuadrant operator namespace:

```yaml
apiVersion: rbac.authorization.k8s.io/v1
kind: Role
metadata:
  name: kuadrant-topology-viewer
  namespace: <kuadrant-operator-namespace>
rules:
- apiGroups: [""]
  resources: ["configmaps"]
  resourceNames: ["topology"]
  verbs: ["get"]
```

> [!IMPORTANT]
> The topology ConfigMap role cannot be collapsed into the ClusterRole above via a ClusterRoleBinding. Kubernetes ignores `resourceNames` restrictions when used with ClusterRoleBindings - they only take effect with namespace-scoped RoleBindings.

## E2E test coverage

Tests in `e2e/tests/rbac.spec.ts` verify every permission check above using four personas:

| Persona | Type | Permissions | Tests |
|-|-|-|-|
| `test-dev` | Role (kuadrant-test) | httproutes CRUD, gateways read | No policy access; overview redirects to ns/default (Access Denied there); cards visible after switching to kuadrant-test; topology denied |
| `test-viewer` | Role (kuadrant-test) | authpolicies + ratelimitpolicies read-only, gateways + httproutes read-only | Tabs visible but create disabled; DNS/TLS tabs visible but content permission-gated; overview redirects to ns/default (Access Denied there); cards visible after switching to kuadrant-test |
| `test-devops` | Role (kuadrant-test) | authpolicies + ratelimitpolicies CRUD, gateways + httproutes read | Auth/RateLimit tabs + create enabled; DNS/TLS tabs visible but content permission-gated; overview redirects to ns/default (Access Denied there); cards visible after switching to kuadrant-test |
| `test-admin` | ClusterRole | All kuadrant + gateway resources CRUD, configmaps read | All tabs visible; all create enabled; stays on the all-namespaces overview with cards visible; topology accessible |

## Known limitations

| Area | Limitation |
|-|-|
| Overview page | The all-namespaces view requires cluster-wide permissions. Namespace-scoped users are redirected to a single-namespace view and cannot see an aggregate across every namespace they have access to. |
| Overview - gateway health | The gateway health summary card is not gated by RBAC. It watches gateways in the active namespace, and cluster wide only on the all namespaces view. It shows 0/0/0 until the user is on a namespace where they can list gateways. |
| Policies page - tabs | Individual policy tabs (DNS, TLS, Auth, etc.) are always visible in admin perspective. Users without `list` permission see a "no permission" message inside the tab, but the tab itself is not hidden. Only the "All Policies" view filters by RBAC. |
| Policy Topology | The topology graph represents the full cluster. Namespace-scoped users can view it if granted `get` on the topology ConfigMap, but cannot filter it to their namespace. |
