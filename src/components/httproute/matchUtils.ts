import {
  HTTPRouteMatch,
  HTTPRouteHeader,
  HTTPRouteQueryParam,
  HTTPRoutePathType,
  HTTPRouteMethod,
} from './types';
import { stringOr } from '../../utils/yamlDraft';

const VALID_PATH_TYPES: HTTPRoutePathType[] = ['Exact', 'PathPrefix', 'RegularExpression'];
const VALID_METHODS: HTTPRouteMethod[] = [
  'GET',
  'HEAD',
  'POST',
  'PUT',
  'DELETE',
  'CONNECT',
  'OPTIONS',
  'TRACE',
  'PATCH',
];

export const generateMatchesForYAML = (matches: HTTPRouteMatch[]) => {
  if (!matches || matches.length === 0) {
    return [];
  }

  return matches
    .map((match) => {
      const yamlMatch: {
        path?: { type: HTTPRouteMatch['pathType']; value: string };
        method?: string;
        headers?: {
          type: HTTPRouteMatch['headers'][number]['type'];
          name: string;
          value: string;
        }[];
        queryParams?: {
          type: HTTPRouteMatch['queryParams'][number]['type'];
          name: string;
          value: string;
        }[];
      } = {};
      if (match.pathType && match.pathValue) {
        yamlMatch.path = {
          type: match.pathType,
          value: match.pathValue,
        };
      }
      if (match.method) {
        yamlMatch.method = match.method;
      }

      if (match.headers && match.headers.length > 0) {
        const validHeaders = match.headers
          .filter((h) => h.name && h.value && h.name.trim() !== '' && h.value.trim() !== '')
          .map((h) => ({
            type: h.type,
            name: h.name,
            value: h.value,
          }));

        if (validHeaders.length > 0) {
          yamlMatch.headers = validHeaders;
        }
      }

      if (match.queryParams && match.queryParams.length > 0) {
        const validQueryParams = match.queryParams
          .filter((q) => q.name && q.value && q.name.trim() !== '' && q.value.trim() !== '')
          .map((q) => ({
            type: q.type,
            name: q.name,
            value: q.value,
          }));

        if (validQueryParams.length > 0) {
          yamlMatch.queryParams = validQueryParams;
        }
      }

      return yamlMatch;
    })
    .filter(Boolean);
};

export const parseMatchesFromYAML = (
  yamlMatches: Array<
    | undefined
    | null
    | {
        path?: { type?: string; value?: string };
        method?: string;
        headers?: Array<{ type?: string; name?: string; value?: string }>;
        queryParams?: Array<{ type?: string; name?: string; value?: string }>;
      }
  >,
): HTTPRouteMatch[] => {
  if (!yamlMatches || !Array.isArray(yamlMatches)) {
    return [];
  }

  return yamlMatches
    .filter((match) => match != null)
    .map((match, matchIndex: number) => {
      const hasPath = match.path != null;
      const hasMethod = VALID_METHODS.includes(match.method as HTTPRouteMethod);
      const hasHeaders = Array.isArray(match.headers) && match.headers.length > 0;
      const hasQueryParams = Array.isArray(match.queryParams) && match.queryParams.length > 0;
      const shouldDefaultPath = !hasPath && !hasMethod && !hasHeaders && !hasQueryParams;

      const pathType: HTTPRoutePathType = hasPath
        ? VALID_PATH_TYPES.includes(match.path?.type as HTTPRoutePathType)
          ? (match.path!.type as HTTPRoutePathType)
          : 'PathPrefix'
        : shouldDefaultPath
          ? 'PathPrefix'
          : '';
      const pathValue = hasPath ? stringOr(match.path?.value, '/') : shouldDefaultPath ? '/' : '';

      return {
        id: `match-${Date.now()}-${matchIndex}`,
        pathType,
        pathValue,
        method: hasMethod ? (match.method as HTTPRouteMethod) : '',
        headers: match.headers
          ? match.headers.map((header, headerIndex: number): HTTPRouteHeader => ({
              id: `header-${Date.now()}-${headerIndex}`,
              type: stringOr(header.type, 'Exact') as HTTPRouteHeader['type'],
              name: stringOr(header.name, ''),
              value: stringOr(header.value, ''),
            }))
          : [],
        queryParams: match.queryParams
          ? match.queryParams.map((queryParam, queryParamIndex: number): HTTPRouteQueryParam => ({
              id: `queryparam-${Date.now()}-${queryParamIndex}`,
              type: stringOr(queryParam.type, 'Exact') as HTTPRouteQueryParam['type'],
              name: stringOr(queryParam.name, ''),
              value: stringOr(queryParam.value, ''),
            }))
          : [],
      };
    });
};

export const validateMatchesInRule = (matches: HTTPRouteMatch[]): boolean => {
  return (
    matches.length === 0 ||
    matches.every((match) => {
      const hasPath = Boolean(match.pathType && match.pathValue);
      const hasPartialPath = Boolean(match.pathType) !== Boolean(match.pathValue);
      if (hasPartialPath) {
        return false;
      }
      const hasValidHeaders = (match.headers || []).some(
        (h) => h.name.trim() !== '' && h.value.trim() !== '',
      );
      const hasValidQueryParams = (match.queryParams || []).some(
        (q) => q.name.trim() !== '' && q.value.trim() !== '',
      );
      return hasPath || Boolean(match.method) || hasValidHeaders || hasValidQueryParams;
    })
  );
};

type TranslateFn = (key: string) => string;
const identity = (key: string) => key;

const formatKeyValueCriteria = (
  items: Array<{ name: string; value: string }> | undefined,
  label: string,
): string => {
  const formatted = (items || [])
    .filter((item) => item.name.trim() !== '' && item.value.trim() !== '')
    .map((item) => `${item.name.trim()}=${item.value.trim()}`);
  return formatted.length > 0 ? `${label}: ${formatted.join(' & ')}` : '';
};

export const formatMatchesForDisplay = (
  matches: HTTPRouteMatch[],
  t: TranslateFn = identity,
): string => {
  if (!matches || matches.length === 0) {
    return '—';
  }

  return matches
    .map((match) => {
      const pathPart =
        match.pathType && match.pathValue ? `${match.pathType} ${match.pathValue}` : '';
      const headerPart = formatKeyValueCriteria(match.headers, t('headers'));
      const queryPart = formatKeyValueCriteria(match.queryParams, t('query'));
      const parts = [pathPart, match.method || '', headerPart, queryPart].filter(Boolean);
      return parts.length > 0 ? parts.join(' / ') : '—';
    })
    .join(', ');
};
