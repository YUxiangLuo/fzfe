import { useEffect, type ReactNode } from "react";
import { useExperimentStore } from "../store/experiment";
import { useToast } from "../shared/contexts/ToastContext";
import { toastEventBus } from "../utils/toastEventBus";
import { STEPS } from "../constants/steps";
import { useAutoRetryLoader } from "../hooks/useAutoRetryLoader";

interface ExperimentStoreProviderProps {
  children: ReactNode;
}

/**
 * Provider component that initializes the experiment store
 * and auto-loads sales/field data when needed
 */
export const ExperimentStoreProvider = ({ children }: ExperimentStoreProviderProps) => {
  const { addToast } = useToast();
  const initialize = useExperimentStore((state) => state.initialize);
  const selectedIndustry = useExperimentStore(store => store.state.selected_industry);
  const selectedCompany = useExperimentStore(store => store.state.selected_company);
  const selectedProduct = useExperimentStore(store => store.state.selected_product);
  const productStepCompleted = useExperimentStore(store => store.state.highest_completed_step >= STEPS.PRODUCT);
  const isLoadingSales = useExperimentStore(store => store.ui.isLoadingSales);
  const salesDataError = useExperimentStore(store => store.ui.salesDataError);
  const isLoadingFields = useExperimentStore(store => store.ui.isLoadingFields);
  const productFieldsError = useExperimentStore(store => store.ui.productFieldsError);
  const loadProductSalesData = useExperimentStore((state) => state.loadProductSalesData);
  const loadProductFieldOptions = useExperimentStore((state) => state.loadProductFieldOptions);
  const productSalesData = useExperimentStore((state) => state.productSalesData);
  const productFieldOptions = useExperimentStore((state) => state.productFieldOptions);

  // Subscribe to toast events from the store using EventEmitter pattern
  useEffect(() => {
    const unsubscribe = toastEventBus.subscribe((event) => {
      addToast(event.message, event.type, event.duration);
    });
    return unsubscribe;
  }, [addToast]);

  // Initialize store on mount
  useEffect(() => {
    initialize();
  }, [initialize]);

  const shouldLoadProductData = !!(
    selectedIndustry &&
    selectedCompany &&
    selectedProduct &&
    productStepCompleted
  );

  // Auto-load and retry sales data
  useAutoRetryLoader({
    shouldLoad: shouldLoadProductData,
    data: productSalesData,
    isLoading: isLoadingSales,
    error: salesDataError,
    selectedIndustry,
    selectedCompany,
    selectedProduct,
    load: loadProductSalesData,
  });

  // Auto-load and retry field options
  useAutoRetryLoader({
    shouldLoad: shouldLoadProductData,
    data: productFieldOptions,
    isLoading: isLoadingFields,
    error: productFieldsError,
    selectedIndustry,
    selectedCompany,
    selectedProduct,
    load: loadProductFieldOptions,
  });

  return <>{children}</>;
};
