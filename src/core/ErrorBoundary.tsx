import { Component, type ReactNode } from "react";

interface Props {
  children: ReactNode;
  fallback: (error: unknown) => ReactNode;
}

interface State {
  children: ReactNode;
  failure?: { error: unknown };
}

/** Shows `fallback` where its children throw and leaves the rest working; new children are tried again. */
export class ErrorBoundary extends Component<Props, State> {
  state: State = { children: this.props.children };

  static getDerivedStateFromError(error: unknown): Partial<State> {
    return { failure: { error } };
  }

  static getDerivedStateFromProps({ children }: Props, state: State): State | null {
    return children === state.children ? null : { children, failure: undefined };
  }

  render() {
    const { failure } = this.state;
    return failure ? this.props.fallback(failure.error) : this.props.children;
  }
}
