import ChowClient from "./chow-client";
import { ErrorBoundary } from "./components/error-boundary";

export default function Page() {
  return (
    <ErrorBoundary>
      <ChowClient />
    </ErrorBoundary>
  );
}
