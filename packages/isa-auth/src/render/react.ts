/**
 * React Type-Safe Wrapper Component & Hook for ISA-AUTH
 * Compatible with Next.js, Vite, CRA, Remix, and standard React apps.
 */
import type { CoreProviderType } from 'isa-auth-core';
import type { IsaAuth } from '../index';

export interface IsaAuthButtonProps {
  auth?: IsaAuth;
  provider: CoreProviderType;
  label?: string;
  className?: string;
  style?: Record<string, string | number>;
  onSuccess?: (user: any) => void;
  onError?: (error: any) => void;
  children?: any;
}

/**
 * Creates a strongly typed React Component from an IsaAuth instance.
 * Accepts optional `reactInstance` for environments where `React` is not attached to window.
 */
export function createReactAuthButton(authInstance?: IsaAuth, reactInstance?: any) {
  return function IsaAuthButton(props: IsaAuthButtonProps) {
    const { provider, label, className, style, onSuccess, onError, children } = props;
    const targetAuth = props.auth || authInstance;

    if (!targetAuth) {
      console.warn('[ISA-AUTH] IsaAuth instance is required for IsaAuthButton.');
      return null;
    }

    if (typeof window === 'undefined') {
      return null;
    }

    const React =
      reactInstance ||
      (globalThis as any).React ||
      (typeof window !== 'undefined' ? (window as any).React : undefined);

    if (!React) {
      console.warn(
        '[ISA-AUTH] React is required to render IsaAuthButton. Pass your React instance as createReactAuthButton(auth, React).'
      );
      return null;
    }

    const handleClick = async () => {
      try {
        const res = await targetAuth.signIn(provider);
        if (onSuccess) onSuccess(res || targetAuth.getUserInfo());
      } catch (err) {
        if (onError) onError(err);
      }
    };

    const buttonData = (targetAuth as any).getButton?.(provider);
    const data =
      typeof buttonData?.toJSON === 'function' ? buttonData.toJSON() : buttonData || {};

    const buttonStyle = {
      display: 'inline-flex',
      alignItems: 'center',
      justifyContent: 'center',
      gap: '10px',
      cursor: 'pointer',
      width: '100%',
      ...data.style,
      ...style,
    };

    const iconElement = data.svg
      ? React.createElement('span', {
          className: 'isa-auth-icon',
          dangerouslySetInnerHTML: { __html: data.svg },
          style: { display: 'inline-flex', alignItems: 'center' },
        })
      : null;

    return React.createElement(
      'button',
      {
        type: 'button',
        onClick: handleClick,
        className: className || data.className || 'isa-auth-button',
        style: buttonStyle,
        'data-provider': provider,
      },
      iconElement,
      React.createElement(
        'span',
        null,
        children || label || data.text || `Sign in with ${provider}`
      )
    );
  };
}

/**
 * React hook for reactive ISA-AUTH state subscription.
 * Accepts an IsaAuth instance and optional reactInstance.
 */
export function useIsaAuth(auth: IsaAuth, reactInstance?: any) {
  const React =
    reactInstance ||
    (globalThis as any).React ||
    (typeof window !== 'undefined' ? (window as any).React : undefined);

  if (!React) {
    throw new Error(
      '[ISA-AUTH] React instance must be provided or globally available to use useIsaAuth(). Pass React as useIsaAuth(auth, React).'
    );
  }

  const [isAuthenticated, setIsAuthenticated] = React.useState(auth.isAuthenticated());
  const [user, setUser] = React.useState(auth.getUserInfo());
  const [token, setToken] = React.useState(auth.getAccessToken());

  React.useEffect(() => {
    const unsub = auth.subscribe((state: boolean) => {
      setIsAuthenticated(state);
      setUser(auth.getUserInfo());
      setToken(auth.getAccessToken());
    });
    return () => {
      if (typeof unsub === 'function') unsub();
    };
  }, [auth]);

  return {
    isAuthenticated,
    user,
    token,
    signIn: (provider?: CoreProviderType) => auth.signIn(provider),
    signOut: () => auth.signOut(),
    getAccessToken: () => auth.getAccessToken(),
    getUserInfo: () => auth.getUserInfo(),
    can: (action: string, context?: any) => auth.can(action, context),
    is: (role: string) => auth.is(role),
  };
}
