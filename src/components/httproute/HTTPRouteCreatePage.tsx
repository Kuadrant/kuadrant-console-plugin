import * as React from 'react';
import Helmet from 'react-helmet';
import {
  PageSection,
  Title,
  TextInput,
  FormGroup,
  FormHelperText,
  HelperText,
  HelperTextItem,
  Form,
  Button,
  ButtonVariant,
  ActionGroup,
  Alert,
  Modal,
  AlertVariant,
  Tabs,
  Tab,
  TabTitleText,
  ValidatedOptions,
} from '@patternfly/react-core';
import { PlusCircleIcon, MinusCircleIcon, TrashIcon, EditIcon } from '@patternfly/react-icons';
import { useTranslation } from 'react-i18next';
import {
  ResourceYAMLEditor,
  getGroupVersionKindForResource,
  useK8sModel,
  useK8sWatchResource,
  useActiveNamespace,
} from '@openshift-console/dynamic-plugin-sdk';
import { useLocation, useNavigate } from 'react-router';
import * as yaml from 'js-yaml';
import { stringArray, stringOr } from '../../utils/yamlDraft';
import ParentReferencesSelect, {
  GatewayForSelect,
  RequiredParentReference,
} from '../../utils/ParentReferencesSelect';
import { Table, Tbody, Td, Th, Thead, Tr } from '@patternfly/react-table';
import { HTTPRouteResource, HTTPRouteMatch } from './types';
import {
  generateFiltersForYAML,
  parseFiltersFromYAML,
  getFilterSummary,
} from './filters/filterUtils';
import {
  generateMatchesForYAML,
  parseMatchesFromYAML,
  validateMatchesInRule,
  formatMatchesForDisplay,
} from './matchUtils';
import HTTPRouteRuleWizard from './HTTPRouteRuleWizard';
import KuadrantCreateUpdate from '../KuadrantCreateUpdate';
import { handleCancel } from '../../utils/cancel';
import { validateRequired, validateK8sName } from '../../utils/validation';
import '../css/gateway-api-plugin.css';

interface ParentReference {
  id: string;
  gatewayName: string;
  gatewayNamespace: string;
  sectionName: string;
  port: number;
  isExpanded?: boolean;
}

interface HTTPRouteCreatePageProps {
  onFormChange?: (resource: HTTPRouteResource, isValid: boolean) => void;
  isEmbedded?: boolean;
  // Additional, not-yet-persisted Gateways to offer as parentRef options (e.g. a
  // draft Gateway from an enclosing wizard). Not passed by the standalone page.
  extraGateways?: GatewayForSelect[];
  // Hydrate the form from a previously built resource on mount. Used when this page
  // is embedded in a wizard step that unmounts on navigation, so returning to the
  // step restores the user's input instead of showing a blank form.
  initialResource?: HTTPRouteResource;
  // Reconcile parentRefs against draft Gateways from an enclosing wizard (clear/
  // refresh stale selections when the draft Gateway changes upstream). Off by
  // default so the standalone page is untouched.
  reconcileParentRefs?: boolean;
  // Optional predicate to restrict which Gateways can be selected as parent references.
  gatewayFilter?: (gateway: GatewayForSelect) => boolean;
  // The MCP wizard uses this to keep manually-created routes attached to the
  // Gateway/listener selected in the preceding steps.
  requiredParentRef?: RequiredParentReference;
}

const HTTPRouteCreatePage: React.FC<HTTPRouteCreatePageProps> = ({
  onFormChange,
  isEmbedded,
  extraGateways,
  initialResource,
  reconcileParentRefs,
  gatewayFilter,
  requiredParentRef,
}) => {
  const { t } = useTranslation('plugin__kuadrant-console-plugin');
  const [createView, setCreateView] = React.useState<'form' | 'yaml'>('form');
  const [routeName, setRouteName] = React.useState('');
  const [routeNameError, setRouteNameError] = React.useState<string | null>(null);
  const [routeNameTouched, setRouteNameTouched] = React.useState(false);
  const [hostnames, setHostnames] = React.useState<string[]>([]);
  const [selectedNamespaceRaw] = useActiveNamespace();

  // YAML editor state
  const [yamlContent, setYamlContent] = React.useState<unknown>(null);
  const [yamlError, setYamlError] = React.useState<string | null>(null);
  const [parentRefs, setParentRefs] = React.useState<ParentReference[]>(() =>
    requiredParentRef ? [{ ...requiredParentRef }] : [],
  );

  // Metadata for determining edit/create mode
  const [originalMetadata, setOriginalMetadata] = React.useState<
    HTTPRouteResource['metadata'] | null
  >(null);

  //   Determine mode by checking originalMetadata
  const isEdit = !!originalMetadata;
  type RuleUI = {
    id: string;
    matches: HTTPRouteMatch[];
    filters: ReturnType<typeof parseFiltersFromYAML>;
    serviceName: string;
    servicePort: number;
  };
  const [rules, setRules] = React.useState<RuleUI[]>([]);
  const [isRuleModalOpen, setIsRuleModalOpen] = React.useState(false);
  const ruleModalContainerRef = React.useRef<HTMLDivElement>(null);

  const [currentRule, setCurrentRule] = React.useState<RuleUI>({
    id: 'rule-1',
    matches: [], // Array of match objects
    filters: [], // Filters array
    serviceName: '', // Backend service name
    servicePort: 80, // Backend service port
  });

  const [editingRuleIndex, setEditingRuleIndex] = React.useState<number | null>(null);

  const location = useLocation();
  const navigate = useNavigate();
  const segments = location.pathname.split('/');
  const nsIndex = segments.indexOf('ns');
  const namespaceEdit = nsIndex >= 0 ? segments[nsIndex + 1] : undefined;
  const resourceIndex = segments.findIndex((s) => s.includes('~'));
  const nameEdit = resourceIndex >= 0 ? segments[resourceIndex + 1] : undefined;
  const selectedNamespace =
    !selectedNamespaceRaw || selectedNamespaceRaw === '#ALL_NS#' ? 'default' : selectedNamespaceRaw;

  const requiredParentReference = requiredParentRef;

  const isRequiredParentReference = React.useCallback(
    (parentRef: ParentReference) =>
      !!requiredParentReference &&
      parentRef.gatewayName === requiredParentReference.gatewayName &&
      parentRef.gatewayNamespace === requiredParentReference.gatewayNamespace &&
      (!parentRef.sectionName || parentRef.sectionName === requiredParentReference.sectionName),
    [requiredParentReference],
  );

  React.useEffect(() => {
    if (!requiredParentReference) return;

    setParentRefs((currentParentRefs) => {
      const currentRequired = currentParentRefs.find(
        (parentRef) => parentRef.id === requiredParentReference.id,
      );
      const requiredIsUnchanged =
        currentRequired &&
        currentRequired.gatewayName === requiredParentReference.gatewayName &&
        currentRequired.gatewayNamespace === requiredParentReference.gatewayNamespace &&
        currentRequired.sectionName === requiredParentReference.sectionName &&
        currentRequired.port === requiredParentReference.port;

      if (requiredIsUnchanged && currentParentRefs[0]?.id === requiredParentReference.id) {
        return currentParentRefs;
      }

      return [
        requiredParentReference,
        ...currentParentRefs.filter(
          (parentRef) =>
            parentRef.id !== requiredParentReference.id && !isRequiredParentReference(parentRef),
        ),
      ];
    });
  }, [requiredParentReference, isRequiredParentReference]);

  // Function to add a new hostname field
  const addHostnameField = () => {
    setHostnames([...hostnames, '']);
  };

  //Function to remove a hostname field
  const removeHostnameField = (index: number) => {
    const newHostnames = hostnames.filter((_, i) => i !== index);
    setHostnames(newHostnames);
  };

  // Function to update a hostname value
  const updateHostname = (value: string, index: number) => {
    const newHostnames = [...hostnames];
    newHostnames[index] = value;
    setHostnames(newHostnames);
  };

  // When form completed, build HTTPRoute resource object from form data (following Gateway pattern)
  const httpRouteObject = React.useMemo(() => {
    // Filter out empty hostnames
    const validHostnames = hostnames.filter((h) => h.trim().length > 0);
    const effectiveParentRefs = requiredParentReference
      ? [
          requiredParentReference,
          ...parentRefs.filter(
            (parentRef) =>
              parentRef.id !== requiredParentReference.id && !isRequiredParentReference(parentRef),
          ),
        ]
      : parentRefs;
    const validParentRefs = effectiveParentRefs.filter((ref) => ref.gatewayName);

    const httpRoute = {
      apiVersion: 'gateway.networking.k8s.io/v1',
      kind: 'HTTPRoute',
      metadata: originalMetadata
        ? {
            ...originalMetadata,
            name: routeName,
          }
        : {
            name: routeName,
            namespace: selectedNamespace,
          },
      spec: {
        parentRefs: validParentRefs.map((ref) => ({
          name: ref.gatewayName,
          ...(ref.gatewayNamespace !== selectedNamespace
            ? { namespace: ref.gatewayNamespace }
            : {}),
          ...(ref.sectionName ? { sectionName: ref.sectionName } : {}),
          ...(ref.sectionName && ref.port ? { port: ref.port } : {}),
        })),
        ...(validHostnames.length > 0 ? { hostnames: validHostnames } : {}),
        rules: rules.map((rule) => ({
          ...(rule.matches.length > 0 ? { matches: generateMatchesForYAML(rule.matches) } : {}),
          ...(rule.filters && rule.filters.length > 0
            ? { filters: generateFiltersForYAML(rule.filters) }
            : {}),
          ...(rule.serviceName
            ? {
                backendRefs: [
                  {
                    name: rule.serviceName,
                    port: rule.servicePort,
                  },
                ],
              }
            : {}),
        })),
      },
    };

    return httpRoute;
  }, [
    routeName,
    hostnames,
    parentRefs,
    rules,
    selectedNamespace,
    originalMetadata,
    requiredParentReference,
    isRequiredParentReference,
  ]);

  const populateFormFromHTTPRoute = (httpRoute: unknown) => {
    try {
      const hr = httpRoute as Partial<HTTPRouteResource>;
      const name = stringOr(hr.metadata?.name, '');
      if (name && name !== routeName) setRouteName(name);

      if (Array.isArray(hr.spec?.hostnames)) {
        const newHostnames = stringArray(hr.spec.hostnames);
        if (JSON.stringify(newHostnames) !== JSON.stringify(hostnames)) setHostnames(newHostnames);
      }

      if (hr.spec?.parentRefs && hr.spec.parentRefs.length > 0) {
        const formattedParentRefs: ParentReference[] = hr.spec.parentRefs.map(
          (ref, index: number) => ({
            id: `parent-${Date.now()}-${index}`,
            gatewayName: stringOr(ref.name, ''),
            gatewayNamespace: stringOr(ref.namespace, selectedNamespace),
            sectionName: stringOr(ref.sectionName, ''),
            port: ref.port || 0,
          }),
        );
        const nextParentRefs = requiredParentReference
          ? [
              requiredParentReference,
              ...formattedParentRefs.filter((parentRef) => !isRequiredParentReference(parentRef)),
            ]
          : formattedParentRefs;
        if (JSON.stringify(nextParentRefs) !== JSON.stringify(parentRefs))
          setParentRefs(nextParentRefs);
      }

      if (hr.spec?.rules && hr.spec.rules.length > 0) {
        const formattedRules = hr.spec.rules.map((rule, index: number) => ({
          id: rules[index]?.id || `rule-${index + 1}`,
          matches: parseMatchesFromYAML(rule.matches),
          filters: parseFiltersFromYAML(rule.filters),
          serviceName: stringOr(rule.backendRefs?.[0]?.name, ''),
          servicePort: rule.backendRefs?.[0]?.port || 80,
        }));
        if (JSON.stringify(formattedRules) !== JSON.stringify(rules)) setRules(formattedRules);
      }

      // Keep form enabled in edit mode to allow changes
    } catch (error) {
      console.error('Error populating form from HTTPRoute:', error);
    }
  };

  const httpRouteGVK = React.useMemo(
    () =>
      getGroupVersionKindForResource({
        apiVersion: 'gateway.networking.k8s.io/v1',
        kind: 'HTTPRoute',
      }),
    [],
  );

  const [httpRouteModel] = useK8sModel({
    group: httpRouteGVK.group,
    version: httpRouteGVK.version,
    kind: httpRouteGVK.kind,
  });

  // Check if there is an HTTPRoute for editing
  const httpRouteWatchResource = React.useMemo(
    () =>
      nameEdit && nameEdit !== '~new'
        ? {
            groupVersionKind: httpRouteGVK,
            isList: false,
            name: nameEdit,
            namespace: namespaceEdit,
          }
        : null,
    [nameEdit, namespaceEdit, httpRouteGVK],
  );

  const [httpRouteData, httpRouteLoaded, httpRouteError] =
    useK8sWatchResource(httpRouteWatchResource);

  const hasInitializedFromResource = React.useRef(false);

  React.useEffect(() => {
    if (
      httpRouteWatchResource &&
      httpRouteLoaded &&
      !httpRouteError &&
      !Array.isArray(httpRouteData)
    ) {
      const httpRouteUpdate = httpRouteData as HTTPRouteResource;
      setOriginalMetadata(httpRouteUpdate.metadata);

      if (!hasInitializedFromResource.current) {
        populateFormFromHTTPRoute(httpRouteUpdate);
        hasInitializedFromResource.current = true;

        // Set initial YAML content if in YAML view
        if (createView === 'yaml') {
          setYamlContent(httpRouteUpdate);
        }
      }
    } else if (httpRouteError) {
      console.error('Failed to fetch the HTTPRoute resource:', httpRouteError);
    }
  }, [httpRouteData, httpRouteLoaded, httpRouteError, httpRouteWatchResource, createView]);

  const parseYAMLToForm = (yamlInput: string) => {
    setYamlError(null);
    try {
      const parsedHTTPRoute = yaml.load(yamlInput);
      if (parsedHTTPRoute && typeof parsedHTTPRoute === 'object') {
        populateFormFromHTTPRoute(parsedHTTPRoute);
      }
    } catch (error: unknown) {
      const err = error as Error;
      const errorMessage =
        err?.message ||
        'Invalid YAML syntax. Please review the HTTPRoute Resource YAML and try again.';
      setYamlError(errorMessage);
      console.warn('Invalid YAML syntax, not updating form:', error);
    }
  };

  const handleYAMLChange = (yamlInput: string) => {
    setYamlContent(yamlInput);
  };

  const handleViewSwitch = (newView: 'form' | 'yaml') => {
    if (newView === 'form' && createView === 'yaml') {
      // Switching from YAML to form - sync YAML to form
      if (yamlContent) {
        parseYAMLToForm(
          typeof yamlContent === 'string' ? yamlContent : JSON.stringify(yamlContent),
        );
      }
    } else if (newView === 'yaml' && createView === 'form') {
      setYamlContent(httpRouteObject);
      setYamlError(null);
    }
    setCreateView(newView);
  };

  // Validation function
  const validateRouteName = React.useCallback(
    (value: string) => {
      const requiredError = validateRequired(value);
      if (requiredError) return t(requiredError);
      const formatError = validateK8sName(value);
      if (formatError) return t(formatError);
      return null;
    },
    [t],
  );

  const handleRouteNameChange = (_event: React.FormEvent<HTMLInputElement>, name: string) => {
    setRouteName(name);
  };

  const formValidation = () => {
    const effectiveParentRefs = requiredParentReference
      ? [
          requiredParentReference,
          ...parentRefs.filter(
            (parentRef) =>
              parentRef.id !== requiredParentReference.id && !isRequiredParentReference(parentRef),
          ),
        ]
      : parentRefs;
    const hasValidParentRef = effectiveParentRefs.some((ref) => ref.gatewayName);

    // Gateway API requires spec.rules to have at least one item (minItems=1),
    // so an HTTPRoute with zero rules is rejected by the API server.
    const hasValidRules =
      rules.length > 0 &&
      rules.every((rule) => {
        const basicFieldsValid = rule.id && rule.serviceName && rule.servicePort > 0;

        const matchesValid = validateMatchesInRule(rule.matches);

        return basicFieldsValid && matchesValid;
      });

    return !!(validateRouteName(routeName) === null && hasValidParentRef && hasValidRules);
  };

  // Build and validate an HTTPRoute directly from the YAML editor's current content.
  // Used to report the active editor's resource via onFormChange: form state and YAML
  // are only synced on a view switch, so consumers driving creation from onFormChange
  // (e.g. the MCP Create HTTPRoute modal) would otherwise miss edits made in YAML.
  const buildResourceFromYAML = (): { resource: HTTPRouteResource | null; isValid: boolean } => {
    if (!yamlContent) return { resource: null, isValid: false };
    try {
      const parsed = (
        typeof yamlContent === 'string' ? yaml.load(yamlContent) : yamlContent
      ) as HTTPRouteResource;
      if (!parsed || typeof parsed !== 'object') return { resource: null, isValid: false };
      const nameValid = validateRouteName(parsed.metadata?.name ?? '') === null;
      const hasParentRef = (parsed.spec?.parentRefs ?? []).some((ref) => !!ref.name);
      const rules = parsed.spec?.rules ?? [];
      const hasRules =
        rules.length > 0 &&
        rules.every((rule) => (rule.backendRefs ?? []).some((b) => !!b.name && (b.port ?? 0) > 0));
      return { resource: parsed, isValid: nameValid && hasParentRef && hasRules };
    } catch {
      return { resource: null, isValid: false };
    }
  };

  // Hydrate the form once from a previously built resource when embedded in a wizard
  // step that unmounts on navigation. Only in create mode — edit mode hydrates from
  // the live cluster watch above.
  const hasHydratedFromInitial = React.useRef(false);
  React.useEffect(() => {
    if (initialResource && !hasHydratedFromInitial.current && (!nameEdit || nameEdit === '~new')) {
      populateFormFromHTTPRoute(initialResource);
      hasHydratedFromInitial.current = true;
    }
  }, [initialResource]);

  const onFormChangeRef = React.useRef(onFormChange);

  React.useEffect(() => {
    onFormChangeRef.current = onFormChange;
  }, [onFormChange]);

  // Skip the first emit when hydrating from initialResource: the built object lags one
  // render behind the setState calls in populateFormFromHTTPRoute, so emitting it would
  // clobber the parent's stored draft with a blank/stale resource.
  const skipInitialEmit = React.useRef(!!initialResource);
  React.useEffect(() => {
    if (skipInitialEmit.current) {
      skipInitialEmit.current = false;
      return;
    }
    const emit = onFormChangeRef.current;
    if (!emit) return;
    // Report whichever editor is active. In YAML view emit the parsed YAML resource so
    // edits there reach the consumer; in Form view emit the form-built object.
    if (createView === 'yaml') {
      const { resource, isValid } = buildResourceFromYAML();
      // When the YAML is unparseable buildResourceFromYAML returns a null resource. Still
      // emit (with isValid: false) so a previously reported valid resource can't linger in
      // the consumer and get created; fall back to the form object to keep resource
      // non-null for consumers that dereference it.
      emit(resource ?? (httpRouteObject as HTTPRouteResource), isValid);
    } else {
      emit(httpRouteObject as HTTPRouteResource, formValidation());
    }
  }, [httpRouteObject, yamlContent, createView]);

  const redirectNamespace = originalMetadata?.namespace ?? namespaceEdit ?? selectedNamespace;
  const redirectPath = `/k8s/ns/${redirectNamespace}/${httpRouteModel?.apiGroup}~${httpRouteModel?.apiVersion}~${httpRouteModel?.kind}/${routeName}`;

  const handleAddRule = () => {
    setEditingRuleIndex(null);
    setCurrentRule({
      id: `rule-${Date.now().toString(36)}`,
      matches: [{ id: 'match-1', pathType: 'PathPrefix', pathValue: '/' }],
      filters: [],
      serviceName: '',
      servicePort: 80,
    });
    setIsRuleModalOpen(true);
  };

  const handleRuleModalClose = () => {
    setIsRuleModalOpen(false);
  };

  const handleRuleSave = () => {
    let newRules: RuleUI[];
    if (editingRuleIndex !== null) {
      // EDIT mode - replace existing rule
      newRules = [...rules];
      newRules[editingRuleIndex] = { ...currentRule };
    } else {
      // CREATE mode - add new rule
      newRules = [...rules, { ...currentRule }];
    }
    setRules(newRules);
    setIsRuleModalOpen(false);
  };

  const handleEditRule = (index: number) => {
    setEditingRuleIndex(index); // Edit mode
    setCurrentRule({ ...rules[index], filters: rules[index].filters || [] }); // Load data into form
    setIsRuleModalOpen(true); // Open modal
  };

  const handleRemoveRule = (index: number) => {
    const newRules = rules.filter((_, i) => i !== index);
    setRules(newRules);
  };

  return (
    <>
      {!isEmbedded && (
        <Helmet>
          <title data-test="example-page-title">
            {isEdit ? t('Edit HTTPRoute') : t('Create HTTPRoute')}
          </title>
        </Helmet>
      )}
      <PageSection hasBodyWrapper={false}>
        {!isEmbedded && (
          <div className="co-m-nav-title">
            <Title headingLevel="h1">{isEdit ? t('Edit HTTPRoute') : t('Create HTTPRoute')}</Title>
            <p className="help-block co-m-pane__heading-help-text">
              {t('HTTPRoute provides a way to route HTTP requests to backends.')}
            </p>
          </div>
        )}
        <Tabs
          activeKey={createView}
          onSelect={(_e, key) => handleViewSwitch(key as 'form' | 'yaml')}
        >
          <Tab eventKey="form" title={<TabTitleText>{t('Form')}</TabTitleText>}>
            <br />
            <PageSection hasBodyWrapper={false}>
              <Form className="co-m-pane__form">
                <FormGroup label={t('HTTPRoute Name')} isRequired fieldId="httproute-name">
                  <TextInput
                    isRequired
                    type="text"
                    id="httproute-name"
                    name="httproute-name"
                    value={routeName}
                    onChange={handleRouteNameChange}
                    onBlur={() => {
                      setRouteNameTouched(true);
                      setRouteNameError(validateRouteName(routeName));
                    }}
                    validated={
                      routeNameTouched && routeNameError
                        ? ValidatedOptions.error
                        : ValidatedOptions.default
                    }
                    isDisabled={isEdit}
                    placeholder={t('HTTPRoute Name')}
                  />
                  <FormHelperText>
                    <HelperText>
                      <HelperTextItem
                        variant={routeNameTouched && routeNameError ? 'error' : 'default'}
                      >
                        {routeNameTouched && routeNameError
                          ? routeNameError
                          : t('Unique name of the HTTPRoute')}
                      </HelperTextItem>
                    </HelperText>
                  </FormHelperText>
                </FormGroup>

                <ParentReferencesSelect
                  parentRefs={parentRefs}
                  onChange={setParentRefs}
                  extraGateways={extraGateways}
                  reconcileParentRefs={reconcileParentRefs}
                  gatewayFilter={gatewayFilter}
                  requiredParentRef={requiredParentReference}
                />

                <FormGroup
                  label={t('Hostnames')}
                  fieldId={hostnames[0] !== undefined ? `hostname-0` : 'hostnames'}
                >
                  <Button
                    variant={ButtonVariant.link}
                    icon={<PlusCircleIcon />}
                    onClick={addHostnameField}
                    isInline
                    style={{ marginBottom: '16px' }}
                  >
                    {t('Add hostname')}
                  </Button>
                  {hostnames.map((hostname, index) => (
                    <div
                      key={index}
                      className="pf-v6-c-form__group-control"
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        gap: '8px',
                        marginBottom: '8px',
                      }}
                    >
                      <TextInput
                        type="text"
                        id={`hostname-${index}`}
                        value={hostname}
                        onChange={(_, value) => updateHostname(value, index)}
                        placeholder={t('example.com')}
                      />
                      <Button
                        variant={ButtonVariant.link}
                        icon={<MinusCircleIcon />}
                        isDanger
                        onClick={() => removeHostnameField(index)}
                      >
                        {t('Remove')}
                      </Button>
                    </div>
                  ))}
                  <FormHelperText>
                    <HelperText>
                      <HelperTextItem>{t('Hostnames for this HTTPRoute')}</HelperTextItem>
                    </HelperText>
                  </FormHelperText>
                </FormGroup>
                <FormGroup
                  label={
                    <div
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        width: '100%',
                      }}
                    >
                      <div>{t('Rules')}</div>
                      <Button variant="secondary" icon={<PlusCircleIcon />} onClick={handleAddRule}>
                        {t('Add rule')}
                      </Button>
                    </div>
                  }
                  fieldId="rules"
                >
                  {rules.length === 0 && (
                    <Alert
                      variant={AlertVariant.warning}
                      isInline
                      title={t('Add at least one rule before creating an HTTPRoute.')}
                    />
                  )}

                  {rules.length > 0 && !isRuleModalOpen && (
                    <Table aria-label={t('Rules table')} variant="compact" borders={false}>
                      <Thead>
                        <Tr>
                          <Th width={15}>{t('Rule ID')}</Th>
                          <Th width={25}>{t('Matches')}</Th>
                          <Th width={20}>{t('Filters')}</Th>
                          <Th width={30}>{t('Backend references')}</Th>
                          <Th width={10}>{t('Actions')}</Th>
                        </Tr>
                      </Thead>
                      <Tbody>
                        {rules.map((rule, index) => (
                          <Tr key={rule.id || index}>
                            <Td dataLabel={t('Rule ID')}>
                              <strong>{rule.id}</strong>
                            </Td>
                            <Td dataLabel={t('Matches')}>
                              <span
                                style={{
                                  color:
                                    rule.matches?.length > 0
                                      ? 'inherit'
                                      : 'var(--pf-v6-global--Color--200)',
                                }}
                              >
                                {formatMatchesForDisplay(rule.matches, t)}
                              </span>
                            </Td>
                            <Td dataLabel={t('Filters')}>
                              {rule.filters && rule.filters.length > 0 ? (
                                <div>
                                  {rule.filters.map((filter, idx: number) => (
                                    <div key={idx}>{getFilterSummary(filter, t)}</div>
                                  ))}
                                </div>
                              ) : (
                                <span style={{ color: 'var(--pf-v6-global--Color--200)' }}>—</span>
                              )}
                            </Td>
                            <Td dataLabel={t('Backend references')}>
                              {rule.serviceName ? (
                                <div>
                                  <strong>{rule.serviceName}:</strong> {rule.servicePort}
                                </div>
                              ) : (
                                <span style={{ color: 'var(--pf-v6-global--Color--200)' }}>—</span>
                              )}
                            </Td>
                            <Td dataLabel={t('Actions')}>
                              <div style={{ display: 'flex', gap: '4px' }}>
                                <Button
                                  variant="plain"
                                  onClick={() => handleEditRule(index)}
                                  aria-label={t('Edit rule')}
                                >
                                  <EditIcon />
                                </Button>
                                <Button
                                  variant="plain"
                                  onClick={() => handleRemoveRule(index)}
                                  isDanger
                                  aria-label={t('Delete rule')}
                                >
                                  <TrashIcon />
                                </Button>
                              </div>
                            </Td>
                          </Tr>
                        ))}
                      </Tbody>
                    </Table>
                  )}

                  <FormHelperText>
                    <HelperText>
                      <HelperTextItem>
                        {t('Rules define how to route HTTP requests to backend services')}
                      </HelperTextItem>
                    </HelperText>
                  </FormHelperText>
                </FormGroup>

                {!isEmbedded && (
                  <ActionGroup>
                    <KuadrantCreateUpdate
                      validation={formValidation()}
                      model={httpRouteModel}
                      resource={httpRouteObject}
                      policyType="HTTPRoute"
                      navigate={navigate}
                      redirectPath={redirectPath}
                      update={isEdit}
                    />
                    <Button variant="link" onClick={() => handleCancel(navigate)}>
                      {t('Cancel')}
                    </Button>
                  </ActionGroup>
                )}
              </Form>
            </PageSection>
          </Tab>
          <Tab eventKey="yaml" title={<TabTitleText>{t('YAML')}</TabTitleText>}>
            <div className="kuadrant-httproute-yaml-editor">
              {yamlError && (
                <Alert
                  variant="warning"
                  title={t('Error: YAML Validation')}
                  isInline
                  className="pf-v6-u-mt-md"
                >
                  {yamlError}
                </Alert>
              )}
              {createView === 'yaml' && (
                <React.Suspense fallback={<div>{t('Loading YAML editor...')}</div>}>
                  <ResourceYAMLEditor
                    initialResource={yamlContent}
                    onChange={handleYAMLChange}
                    create={!isEdit}
                  />
                </React.Suspense>
              )}
            </div>
          </Tab>
        </Tabs>
      </PageSection>
      <div ref={ruleModalContainerRef}>
        {isRuleModalOpen && (
          <Modal
            variant="large"
            aria-label={editingRuleIndex !== null ? t('Edit rule') : t('Add rule')}
            isOpen
            // An enclosing modal hides its body-level siblings on every update.
            // Keep the rule dialog inside it when this form is embedded.
            appendTo={() =>
              ruleModalContainerRef.current?.closest<HTMLElement>('[role="dialog"]') ||
              document.body
            }
          >
            <HTTPRouteRuleWizard
              isOpen={isRuleModalOpen}
              onClose={handleRuleModalClose}
              onSave={handleRuleSave}
              currentRule={currentRule}
              setCurrentRule={setCurrentRule}
              editingRuleIndex={editingRuleIndex}
              t={t}
            />
          </Modal>
        )}
      </div>
    </>
  );
};

export default HTTPRouteCreatePage;
