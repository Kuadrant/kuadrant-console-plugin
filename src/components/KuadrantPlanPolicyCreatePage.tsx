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
  Radio,
  Tabs,
  Tab,
  TabTitleText,
  Button,
  ActionGroup,
  Card,
  CardBody,
  ValidatedOptions,
} from '@patternfly/react-core';
import { useTranslation } from 'react-i18next';
import './kuadrant.css';
import './css/gateway-api-plugin.css';
import { validateRequired, validateK8sName } from '../utils/validation';
import {
  ResourceYAMLEditor,
  getGroupVersionKindForResource,
  useK8sModel,
  useK8sWatchResource,
  K8sResourceCommon,
  useActiveNamespace,
} from '@openshift-console/dynamic-plugin-sdk';
import { useNavigate, useLocation } from 'react-router';
import { GatewayResource } from './gateway/types';
import GatewaySelect from './gateway/GatewaySelect';
import HTTPRouteSelect, { RouteKind } from './httproute/HTTPRouteSelect';
import * as yaml from 'js-yaml';
import { asRecord, recordArray, stringOr } from '../utils/yamlDraft';
import KuadrantCreateUpdate from './KuadrantCreateUpdate';
import { handleCancel } from '../utils/cancel';
import {
  resourceGVKMapping,
  RESOURCES,
  getTargetKindsForPolicy,
  isSupportedTargetRef,
} from '../utils/resources';
import { usePolicyTargetPrefill } from '../hooks/usePolicyTargetPrefill';

const GATEWAY_API_GROUP = RESOURCES.Gateway.gvk.group;
const SUPPORTED_TARGET_KINDS = getTargetKindsForPolicy('PlanPolicy');

interface TargetRef {
  group: string;
  kind: 'Gateway' | 'HTTPRoute' | 'GRPCRoute';
  name: string;
}

interface PlanLimit {
  daily?: number | null;
  weekly?: number | null;
  monthly?: number | null;
  yearly?: number | null;
  custom?: { limit: number; window: string }[];
}

interface Plan {
  tier: string;
  predicate: string;
  limits: PlanLimit;
}

const normalizePlans = (rawPlans: unknown): Plan[] => {
  if (!Array.isArray(rawPlans)) {
    return [{ tier: '', predicate: '', limits: { daily: null } }];
  }

  return recordArray(rawPlans).map((plan): Plan => {
    const limits = asRecord(plan.limits);
    return {
      tier: stringOr(plan.tier, ''),
      predicate: stringOr(plan.predicate, ''),
      // limit values pass through as typed, for the API to check
      limits: { ...limits, custom: recordArray(limits.custom) },
    };
  });
};

const KuadrantPlanPolicyCreatePage: React.FC = () => {
  const { t } = useTranslation('plugin__kuadrant-console-plugin');
  const [createView, setCreateView] = React.useState<'form' | 'yaml'>('form');
  const [policyName, setPolicyName] = React.useState('');
  const [selectedNamespace] = useActiveNamespace();
  const prefilledTarget = usePolicyTargetPrefill('PlanPolicy');
  const [targetRef, setTargetRef] = React.useState<TargetRef>(() => ({
    group: GATEWAY_API_GROUP,
    kind: prefilledTarget?.kind ?? 'HTTPRoute',
    name: prefilledTarget?.name ?? '',
  }));
  const [plans, setPlans] = React.useState<Plan[]>([
    { tier: '', predicate: '', limits: { daily: null } },
  ]);
  const [creationTimestamp, setCreationTimestamp] = React.useState('');
  const [resourceVersion, setResourceVersion] = React.useState('');
  const [formDisabled, setFormDisabled] = React.useState(false);
  const [create, setCreate] = React.useState(true);

  // Validation state
  const [policyNameError, setPolicyNameError] = React.useState<string | null>(null);
  const [policyNameTouched, setPolicyNameTouched] = React.useState(false);
  const [tierErrors, setTierErrors] = React.useState<{ [index: number]: string | null }>({});
  const [tierTouched, setTierTouched] = React.useState<{ [index: number]: boolean }>({});
  const [predicateErrors, setPredicateErrors] = React.useState<{ [index: number]: string | null }>(
    {},
  );
  const [predicateTouched, setPredicateTouched] = React.useState<{ [index: number]: boolean }>({});

  const validatePolicyName = React.useCallback(
    (value: string) => {
      const requiredError = validateRequired(value);
      if (requiredError) return t(requiredError);
      const formatError = validateK8sName(value);
      if (formatError) return t(formatError);
      return null;
    },
    [t],
  );

  const validateTier = React.useCallback(
    (value: string) => {
      const requiredError = validateRequired(value);
      if (requiredError) return t(requiredError);
      // Tier is a freeform string per CRD, no format validation needed
      return null;
    },
    [t],
  );

  const validatePredicate = React.useCallback(
    (value: string) => {
      const requiredError = validateRequired(value);
      if (requiredError) return t(requiredError);
      return null;
    },
    [t],
  );

  const createPlanPolicy = () => {
    return {
      apiVersion:
        resourceGVKMapping['PlanPolicy'].group + '/' + resourceGVKMapping['PlanPolicy'].version,
      kind: resourceGVKMapping['PlanPolicy'].kind,
      metadata: {
        name: policyName,
        namespace: selectedNamespace,
        ...(creationTimestamp ? { creationTimestamp } : {}),
        ...(resourceVersion ? { resourceVersion } : {}),
      },
      spec: {
        targetRef: {
          group: targetRef.group,
          kind: targetRef.kind,
          name: targetRef.name,
        },
        plans: plans
          .filter((p) => p.tier !== '')
          .map((p) => {
            const planLimits = p.limits ?? {};
            const limits: Record<string, unknown> = {};
            if (planLimits.daily !== null && planLimits.daily !== undefined)
              limits.daily = planLimits.daily;
            if (planLimits.weekly !== null && planLimits.weekly !== undefined)
              limits.weekly = planLimits.weekly;
            if (planLimits.monthly !== null && planLimits.monthly !== undefined)
              limits.monthly = planLimits.monthly;
            if (planLimits.yearly !== null && planLimits.yearly !== undefined)
              limits.yearly = planLimits.yearly;
            if (planLimits.custom && planLimits.custom.length > 0)
              limits.custom = planLimits.custom;
            return {
              tier: p.tier,
              predicate: p.predicate,
              ...(Object.keys(limits).length > 0 ? { limits } : {}),
            };
          }),
      },
    };
  };

  const [yamlInput, setYamlInput] = React.useState(createPlanPolicy);
  const planPolicy = createPlanPolicy();
  const planPolicyGVK = getGroupVersionKindForResource({
    apiVersion: `${resourceGVKMapping['PlanPolicy'].group}/${resourceGVKMapping['PlanPolicy'].version}`,
    kind: resourceGVKMapping['PlanPolicy'].kind,
  });
  const [planPolicyModel] = useK8sModel({
    group: planPolicyGVK.group,
    version: planPolicyGVK.version,
    kind: planPolicyGVK.kind,
  });

  const navigate = useNavigate();
  const location = useLocation();
  const pathSplit = location.pathname.split('/');
  const nameEdit = pathSplit[6];
  const namespaceEdit = pathSplit[3];

  interface PlanPolicyEdit extends K8sResourceCommon {
    spec?: {
      targetRef?: {
        group?: string;
        kind?: string;
        name?: string;
      };
      plans?: Plan[];
    };
  }

  const planResource = nameEdit
    ? {
        groupVersionKind: planPolicyGVK,
        isList: false,
        name: nameEdit,
        namespace: namespaceEdit,
      }
    : null;

  const [planData, planLoaded, planError] = useK8sWatchResource(planResource);

  const hasInitializedFromResource = React.useRef(false);

  React.useEffect(() => {
    if (planLoaded && !planError && planData) {
      if (!Array.isArray(planData)) {
        const planPolicyUpdate = planData as PlanPolicyEdit;
        // Always keep resourceVersion/creationTimestamp current so Save doesn't
        // send a stale resourceVersion and hit a 409 conflict once the
        // controller writes status back to the resource.
        setCreationTimestamp(planPolicyUpdate.metadata?.creationTimestamp || '');
        setResourceVersion(planPolicyUpdate.metadata?.resourceVersion || '');
        if (!hasInitializedFromResource.current) {
          setFormDisabled(true);
          setCreate(false);
          setPolicyName(planPolicyUpdate.metadata?.name || '');
          setTargetRef({
            group: planPolicyUpdate.spec?.targetRef?.group || GATEWAY_API_GROUP,
            kind: (planPolicyUpdate.spec?.targetRef?.kind as TargetRef['kind']) || 'HTTPRoute',
            name: planPolicyUpdate.spec?.targetRef?.name || '',
          });
          setPlans(normalizePlans(planPolicyUpdate.spec?.plans));
          hasInitializedFromResource.current = true;
        }
      }
    } else if (planError) {
      console.error('Failed to fetch the resource:', planError);
    }
  }, [planData, planLoaded, planError]);

  const handleYAMLChange = (yamlInput: string) => {
    try {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const parsedYaml = yaml.load(yamlInput) as Record<string, any> | null | undefined;
      setPolicyName(stringOr(parsedYaml?.metadata?.name, ''));
      const parsedTargetRef = parsedYaml?.spec?.targetRef;
      if (
        isSupportedTargetRef(
          'PlanPolicy',
          parsedTargetRef?.group,
          parsedTargetRef?.kind,
          parsedTargetRef?.namespace,
          selectedNamespace,
        )
      ) {
        setTargetRef({
          group: parsedTargetRef.group,
          kind: parsedTargetRef.kind as TargetRef['kind'],
          name: stringOr(parsedTargetRef?.name, ''),
        });
      } else {
        // unsupported group/kind - keep the target empty so the form stays
        // invalid rather than silently submitting a reference the CRD rejects
        setTargetRef({ group: GATEWAY_API_GROUP, kind: 'HTTPRoute', name: '' });
      }
      setPlans(normalizePlans(parsedYaml?.spec?.plans));
    } catch (e) {
      console.error(t('Error parsing YAML:'), e);
    }
  };

  React.useEffect(() => {
    setYamlInput(planPolicy);
  }, [policyName, selectedNamespace, targetRef, plans, creationTimestamp, resourceVersion]);

  const handleTargetTypeChange = (kind: TargetRef['kind']) => {
    setTargetRef({ group: GATEWAY_API_GROUP, kind, name: '' });
  };

  const handleGatewayChange = (gw: GatewayResource) => {
    setTargetRef({ group: GATEWAY_API_GROUP, kind: 'Gateway', name: gw.metadata?.name ?? '' });
  };

  const handleRouteChange = (kind: RouteKind) => (route: { name: string; namespace: string }) => {
    setTargetRef({ group: GATEWAY_API_GROUP, kind, name: route.name ?? '' });
  };

  const selectedGateway: GatewayResource = React.useMemo(
    () =>
      ({
        metadata: {
          name: targetRef.kind === 'Gateway' ? targetRef.name : '',
          namespace: targetRef.kind === 'Gateway' ? selectedNamespace : '',
        },
      }) as GatewayResource,
    [targetRef, selectedNamespace],
  );

  const selectedRoute = React.useMemo(
    () => ({
      name: targetRef.kind === 'Gateway' ? '' : targetRef.name,
      namespace: targetRef.kind === 'Gateway' ? '' : selectedNamespace,
    }),
    [targetRef, selectedNamespace],
  );

  const addPlan = () => {
    setPlans([...plans, { tier: '', predicate: '', limits: { daily: null } }]);
  };

  const removePlan = (index: number) => {
    if (plans.length > 1) {
      setPlans(plans.filter((_, i) => i !== index));
      // The validation maps are keyed by array index, so removing a plan must
      // shift every entry after `index` down by one — otherwise an error or
      // touched flag would stay attached to the wrong plan row.
      const reindex = <T,>(map: { [index: number]: T }): { [index: number]: T } => {
        const next: { [index: number]: T } = {};
        Object.keys(map).forEach((key) => {
          const i = Number(key);
          if (i < index) next[i] = map[i];
          else if (i > index) next[i - 1] = map[i];
        });
        return next;
      };
      setTierErrors(reindex);
      setTierTouched(reindex);
      setPredicateErrors(reindex);
      setPredicateTouched(reindex);
    }
  };

  const updatePlan = (index: number, field: keyof Plan, value: string | PlanLimit) => {
    const updated = [...plans];
    updated[index] = { ...updated[index], [field]: value };
    setPlans(updated);
  };

  const isFormValid = !!(
    validatePolicyName(policyName) === null &&
    validateRequired(targetRef.name) === null &&
    validateK8sName(targetRef.name) === null &&
    plans.some((p) => p.tier !== '') &&
    plans
      .filter((p) => p.tier !== '')
      .every((p) => validateTier(p.tier) === null && validateRequired(p.predicate) === null)
  );

  const handleCancelResource = () => {
    handleCancel(navigate);
  };

  return (
    <>
      <Helmet>
        <title data-test="example-page-title">
          {create ? t('Create Plan Policy') : t('Edit Plan Policy')}
        </title>
      </Helmet>
      <PageSection hasBodyWrapper={false}>
        <div className="co-m-nav-title">
          <Title headingLevel="h1">
            {create ? t('Create Plan Policy') : t('Edit Plan Policy')}
          </Title>
          <p className="help-block">
            {t('PlanPolicy configures plan-based rate limiting for your HTTPRoute')}
          </p>
        </div>
        <Tabs activeKey={createView} onSelect={(_e, key) => setCreateView(key as 'form' | 'yaml')}>
          <Tab eventKey="form" title={<TabTitleText>{t('Form')}</TabTitleText>}>
            <PageSection hasBodyWrapper={false}>
              <Form className="co-m-pane__form">
                <FormGroup label={t('Policy Name')} isRequired fieldId="policy-name">
                  <TextInput
                    isRequired
                    type="text"
                    id="policy-name"
                    name="policy-name"
                    value={policyName}
                    onChange={(_event, val) => setPolicyName(val)}
                    onBlur={() => {
                      setPolicyNameTouched(true);
                      setPolicyNameError(validatePolicyName(policyName));
                    }}
                    validated={
                      policyNameTouched && policyNameError
                        ? ValidatedOptions.error
                        : ValidatedOptions.default
                    }
                    isDisabled={formDisabled}
                    placeholder={t('Policy name')}
                  />
                  <FormHelperText>
                    <HelperText>
                      <HelperTextItem
                        variant={policyNameTouched && policyNameError ? 'error' : 'default'}
                      >
                        {policyNameTouched && policyNameError
                          ? policyNameError
                          : t('Unique name of the Plan Policy')}
                      </HelperTextItem>
                    </HelperText>
                  </FormHelperText>
                </FormGroup>

                <FormGroup
                  className="kuadrant-target-type-toggle"
                  role="radiogroup"
                  isInline
                  fieldId="target-type-radio-group"
                  label={t('Target Type')}
                >
                  <Radio
                    name="target-type-radio"
                    label={t('Gateway')}
                    id="target-type-radio-gateway"
                    isChecked={targetRef.kind === 'Gateway'}
                    onChange={() => handleTargetTypeChange('Gateway')}
                    isDisabled={formDisabled}
                  />
                  <Radio
                    name="target-type-radio"
                    label={t('HTTPRoute')}
                    id="target-type-radio-httproute"
                    isChecked={targetRef.kind === 'HTTPRoute'}
                    onChange={() => handleTargetTypeChange('HTTPRoute')}
                    isDisabled={formDisabled}
                  />
                  {SUPPORTED_TARGET_KINDS.includes('GRPCRoute') && (
                    <Radio
                      name="target-type-radio"
                      label={t('GRPCRoute')}
                      id="target-type-radio-grpcroute"
                      isChecked={targetRef.kind === 'GRPCRoute'}
                      onChange={() => handleTargetTypeChange('GRPCRoute')}
                      isDisabled={formDisabled}
                    />
                  )}
                </FormGroup>
                {targetRef.kind === 'Gateway' && (
                  <GatewaySelect
                    selectedGateway={selectedGateway}
                    onChange={handleGatewayChange}
                    namespace={selectedNamespace}
                    isDisabled={formDisabled}
                  />
                )}
                {targetRef.kind === 'HTTPRoute' && (
                  <HTTPRouteSelect
                    selectedRoute={selectedRoute}
                    onChange={handleRouteChange('HTTPRoute')}
                    namespace={selectedNamespace}
                    isDisabled={formDisabled}
                  />
                )}
                {targetRef.kind === 'GRPCRoute' && SUPPORTED_TARGET_KINDS.includes('GRPCRoute') && (
                  <HTTPRouteSelect
                    kind="GRPCRoute"
                    selectedRoute={selectedRoute}
                    onChange={handleRouteChange('GRPCRoute')}
                    namespace={selectedNamespace}
                    isDisabled={formDisabled}
                  />
                )}

                <FormGroup label={t('Plans')} fieldId="plans">
                  {plans.map((plan, i) => {
                    const planLimits = plan.limits ?? {};
                    return (
                      <Card key={i} className="pf-u-mb-sm pf-u-p-md" isPlain>
                        <CardBody>
                          <Title headingLevel="h3" size="md" className="pf-u-mb-md">
                            {t('Plan')} {i + 1}
                          </Title>
                          <FormGroup label={t('Tier')} isRequired fieldId={`plan-tier-${i}`}>
                            <TextInput
                              isRequired
                              type="text"
                              id={`plan-tier-${i}`}
                              value={plan.tier}
                              onChange={(_event, val) => updatePlan(i, 'tier', val)}
                              onBlur={() => {
                                setTierTouched((prev) => ({ ...prev, [i]: true }));
                                setTierErrors((prev) => ({
                                  ...prev,
                                  [i]: validateTier(plan.tier),
                                }));
                              }}
                              validated={
                                tierTouched[i] && tierErrors[i]
                                  ? ValidatedOptions.error
                                  : ValidatedOptions.default
                              }
                              placeholder={t('e.g. gold, silver, free')}
                            />
                            <FormHelperText>
                              <HelperText>
                                <HelperTextItem
                                  variant={tierTouched[i] && tierErrors[i] ? 'error' : 'default'}
                                >
                                  {tierTouched[i] && tierErrors[i]
                                    ? tierErrors[i]
                                    : t('Tier name (e.g. gold, silver, free)')}
                                </HelperTextItem>
                              </HelperText>
                            </FormHelperText>
                          </FormGroup>
                          <FormGroup
                            label={t('Predicate')}
                            isRequired
                            fieldId={`plan-predicate-${i}`}
                            className="pf-u-mt-md"
                          >
                            <TextInput
                              isRequired
                              type="text"
                              id={`plan-predicate-${i}`}
                              value={plan.predicate}
                              onChange={(_event, val) => updatePlan(i, 'predicate', val)}
                              onBlur={() => {
                                setPredicateTouched((prev) => ({ ...prev, [i]: true }));
                                setPredicateErrors((prev) => ({
                                  ...prev,
                                  [i]: validatePredicate(plan.predicate),
                                }));
                              }}
                              validated={
                                predicateTouched[i] && predicateErrors[i]
                                  ? ValidatedOptions.error
                                  : ValidatedOptions.default
                              }
                              placeholder={t('e.g. auth.identity.tier == "gold"')}
                            />
                            <FormHelperText>
                              <HelperText>
                                <HelperTextItem
                                  variant={
                                    predicateTouched[i] && predicateErrors[i] ? 'error' : 'default'
                                  }
                                >
                                  {predicateTouched[i] && predicateErrors[i]
                                    ? predicateErrors[i]
                                    : t("CEL expression to match this plan's subscribers")}
                                </HelperTextItem>
                              </HelperText>
                            </FormHelperText>
                          </FormGroup>
                          <FormGroup
                            label={t('Daily Limit')}
                            fieldId={`plan-daily-${i}`}
                            className="pf-u-mt-md"
                          >
                            <TextInput
                              type="text"
                              id={`plan-daily-${i}`}
                              value={planLimits.daily ?? ''}
                              onChange={(_event, val) => {
                                if (val === '' || /^\d+$/.test(val)) {
                                  updatePlan(i, 'limits', {
                                    ...planLimits,
                                    daily: val === '' ? null : Number(val),
                                  });
                                }
                              }}
                              placeholder="e.g. 1000"
                            />
                            <FormHelperText>
                              <HelperText>
                                <HelperTextItem>
                                  {t('Maximum requests per day (optional)')}
                                </HelperTextItem>
                              </HelperText>
                            </FormHelperText>
                          </FormGroup>
                          <FormGroup
                            label={t('Weekly Limit')}
                            fieldId={`plan-weekly-${i}`}
                            className="pf-u-mt-md"
                          >
                            <TextInput
                              type="text"
                              id={`plan-weekly-${i}`}
                              value={planLimits.weekly ?? ''}
                              onChange={(_event, val) => {
                                if (val === '' || /^\d+$/.test(val)) {
                                  updatePlan(i, 'limits', {
                                    ...planLimits,
                                    weekly: val === '' ? null : Number(val),
                                  });
                                }
                              }}
                              placeholder="e.g. 5000"
                            />
                            <FormHelperText>
                              <HelperText>
                                <HelperTextItem>
                                  {t('Maximum requests per week (optional)')}
                                </HelperTextItem>
                              </HelperText>
                            </FormHelperText>
                          </FormGroup>
                          <FormGroup
                            label={t('Monthly Limit')}
                            fieldId={`plan-monthly-${i}`}
                            className="pf-u-mt-md"
                          >
                            <TextInput
                              type="text"
                              id={`plan-monthly-${i}`}
                              value={planLimits.monthly ?? ''}
                              onChange={(_event, val) => {
                                if (val === '' || /^\d+$/.test(val)) {
                                  updatePlan(i, 'limits', {
                                    ...planLimits,
                                    monthly: val === '' ? null : Number(val),
                                  });
                                }
                              }}
                              placeholder="e.g. 20000"
                            />
                            <FormHelperText>
                              <HelperText>
                                <HelperTextItem>
                                  {t('Maximum requests per month (optional)')}
                                </HelperTextItem>
                              </HelperText>
                            </FormHelperText>
                          </FormGroup>
                          <FormGroup
                            label={t('Yearly Limit')}
                            fieldId={`plan-yearly-${i}`}
                            className="pf-u-mt-md"
                          >
                            <TextInput
                              type="text"
                              id={`plan-yearly-${i}`}
                              value={planLimits.yearly ?? ''}
                              onChange={(_event, val) => {
                                if (val === '' || /^\d+$/.test(val)) {
                                  updatePlan(i, 'limits', {
                                    ...planLimits,
                                    yearly: val === '' ? null : Number(val),
                                  });
                                }
                              }}
                              placeholder="e.g. 100000"
                            />
                            <FormHelperText>
                              <HelperText>
                                <HelperTextItem>
                                  {t('Maximum requests per year (optional)')}
                                </HelperTextItem>
                              </HelperText>
                            </FormHelperText>
                          </FormGroup>
                          <FormGroup
                            label={t('Custom Limits')}
                            fieldId={`plan-custom-${i}`}
                            className="pf-u-mt-md"
                          >
                            <FormHelperText>
                              <HelperText>
                                <HelperTextItem>
                                  {t('Custom rate limits (limit + time window, e.g. 500 per 1h)')}
                                </HelperTextItem>
                              </HelperText>
                            </FormHelperText>
                            {(planLimits.custom || []).map((entry, j) => (
                              <div
                                key={j}
                                className="pf-u-display-flex pf-u-align-items-center pf-u-mt-sm"
                              >
                                <TextInput
                                  type="text"
                                  id={`plan-custom-limit-${i}-${j}`}
                                  value={entry.limit}
                                  onChange={(_event, val) => {
                                    if (val === '' || /^\d+$/.test(val)) {
                                      const updated = [...(planLimits.custom || [])];
                                      updated[j] = {
                                        ...updated[j],
                                        limit: val === '' ? 0 : Number(val),
                                      };
                                      updatePlan(i, 'limits', { ...planLimits, custom: updated });
                                    }
                                  }}
                                  placeholder={t('Limit')}
                                  style={{ width: '120px', marginRight: '8px' }}
                                />
                                <TextInput
                                  type="text"
                                  id={`plan-custom-window-${i}-${j}`}
                                  value={entry.window}
                                  onChange={(_event, val) => {
                                    const updated = [...(planLimits.custom || [])];
                                    updated[j] = { ...updated[j], window: val };
                                    updatePlan(i, 'limits', { ...planLimits, custom: updated });
                                  }}
                                  placeholder="e.g. 1h, 60s"
                                  style={{ width: '120px', marginRight: '8px' }}
                                />
                                <Button
                                  variant="plain"
                                  aria-label={t('Remove custom limit')}
                                  onClick={() => {
                                    const updated = (planLimits.custom || []).filter(
                                      (_, idx) => idx !== j,
                                    );
                                    updatePlan(i, 'limits', { ...planLimits, custom: updated });
                                  }}
                                >
                                  ✕
                                </Button>
                              </div>
                            ))}
                            <Button
                              variant="link"
                              className="pf-u-mt-sm"
                              onClick={() => {
                                const updated = [
                                  ...(planLimits.custom || []),
                                  { limit: 0, window: '' },
                                ];
                                updatePlan(i, 'limits', { ...planLimits, custom: updated });
                              }}
                            >
                              {t('Add Custom Limit')}
                            </Button>
                          </FormGroup>
                          <div className="pf-u-mt-md">
                            <Button
                              variant="danger"
                              onClick={() => removePlan(i)}
                              isDisabled={plans.length === 1}
                            >
                              {t('Remove Plan')}
                            </Button>
                          </div>
                        </CardBody>
                      </Card>
                    );
                  })}
                  <div className="pf-u-mt-md">
                    <Button variant="secondary" onClick={addPlan}>
                      {t('Add Plan')}
                    </Button>
                  </div>
                </FormGroup>

                <ActionGroup className="pf-u-mt-0">
                  <KuadrantCreateUpdate
                    model={planPolicyModel}
                    resource={planPolicy}
                    policyType="plan"
                    navigate={navigate}
                    validation={isFormValid}
                  />
                  <Button variant="link" onClick={handleCancelResource}>
                    {t('Cancel')}
                  </Button>
                </ActionGroup>
              </Form>
            </PageSection>
          </Tab>
          <Tab eventKey="yaml" title={<TabTitleText>{t('YAML')}</TabTitleText>}>
            <div className="kuadrant-planpolicy-yaml-editor">
              {createView === 'yaml' && (
                <React.Suspense fallback={<div>{t('Loading...')}</div>}>
                  <ResourceYAMLEditor
                    initialResource={yamlInput}
                    create={create}
                    onChange={handleYAMLChange}
                  />
                </React.Suspense>
              )}
            </div>
          </Tab>
        </Tabs>
      </PageSection>
    </>
  );
};

export default KuadrantPlanPolicyCreatePage;
