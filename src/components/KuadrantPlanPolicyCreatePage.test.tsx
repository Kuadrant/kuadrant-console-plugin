import * as React from 'react';
import '@testing-library/jest-dom';
import { render } from '@testing-library/react';
import KuadrantPlanPolicyCreatePage from './KuadrantPlanPolicyCreatePage';

const mockExistingPolicy = {
  apiVersion: 'extensions.kuadrant.io/v1alpha1',
  kind: 'PlanPolicy',
  metadata: {
    name: 'draft-plan-policy',
    namespace: 'default',
  },
  spec: {
    targetRef: {
      group: 'gateway.networking.k8s.io',
      kind: 'HTTPRoute',
      name: 'sample-route',
    },
    plans: [
      {
        tier: 'gold',
        predicate: 'auth.identity.tier == "gold"',
      },
      {
        tier: 'silver',
        predicate: 'auth.identity.tier == "silver"',
        limits: null,
      },
    ],
  },
};

jest.mock('react-i18next', () => ({ useTranslation: () => ({ t: (key: string) => key }) }));

jest.mock('react-router', () => ({
  useNavigate: () => jest.fn(),
  useLocation: () => ({
    pathname: '/k8s/ns/default/extensions.kuadrant.io/v1alpha1/PlanPolicy/draft-plan-policy',
    search: '',
  }),
}));

jest.mock('@openshift-console/dynamic-plugin-sdk', () => ({
  ...jest.requireActual('@openshift-console/dynamic-plugin-sdk'),
  NamespaceBar: () => null,
  useActiveNamespace: () => ['default', jest.fn()],
  useK8sModel: () => [{}, false],
  useK8sWatchResource: (resource: unknown) =>
    resource ? [mockExistingPolicy, true, null] : [[], true, null],
}));

describe('KuadrantPlanPolicyCreatePage', () => {
  it('renders existing resources whose plans have missing or null limits without crashing', () => {
    render(<KuadrantPlanPolicyCreatePage />);

    expect(document.querySelector('#plan-tier-0')).toHaveValue('gold');
    expect(document.querySelector('#plan-daily-0')).toHaveValue('');
    expect(document.querySelector('#plan-tier-1')).toHaveValue('silver');
    expect(document.querySelector('#plan-daily-1')).toHaveValue('');
  });
});
