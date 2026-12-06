import { useState } from "react";
import { useSearchParams } from "react-router";
import { Package, Plus } from "lucide-react";
import { INSURANCE_TYPES, type InsuranceType } from "@claimhub/shared";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Dialog, DialogContent, DialogFooter } from "@/components/ui/dialog";
import { EmptyState, ErrorAlert, Skeleton } from "@/components/ui/feedback";
import { Field, Input } from "@/components/ui/input";
import { PageHeader } from "@/components/ui/page";
import { Select } from "@/components/ui/select";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { errorMessage } from "@/lib/api";
import { cn } from "@/lib/utils";
import { useCreateProduct, useProducts, type Product } from "./api";
import { CoverageTab, DocumentsTab, EligibilityTab, FormTab, WorkflowTab } from "./ProductTabs";

const typeLabel = (type: string) => type[0].toUpperCase() + type.slice(1);

/** Products as in the design: the list on the left, the selected product's tabs on the right. */
export const ProductsPage = () => {
  const products = useProducts();
  const [params, setParams] = useSearchParams();
  const [creating, setCreating] = useState(false);
  const list = products.data?.data ?? [];
  const selected = list.find((p) => p._id === params.get("product")) ?? list[0];
  const select = (id: string) =>
    setParams(
      (current) => {
        const updated = new URLSearchParams(current);
        updated.set("product", id);
        return updated;
      },
      { replace: true },
    );

  return (
    <>
      <PageHeader title="Products" />
      {products.isError && <ErrorAlert message={errorMessage(products.error)} />}
      {products.isPending ? (
        <Skeleton className="h-96" />
      ) : (
        <div className="grid gap-4 md:grid-cols-[220px_minmax(0,1fr)]">
          <div className="grid content-start gap-2">
            <Button variant="outline" onClick={() => setCreating(true)}>
              <Plus /> New product
            </Button>
            {/* Phones: a dropdown; wider screens: the list from the design */}
            <Select value={selected?._id ?? ""} onChange={(e) => select(e.target.value)} aria-label="Product" className="md:hidden">
              {list.map((p) => (
                <option key={p._id} value={p._id}>
                  {p.name}
                </option>
              ))}
            </Select>
            <nav aria-label="Products" className="hidden gap-1 md:grid">
              {list.map((product) => (
                <button
                  key={product._id}
                  type="button"
                  onClick={() => select(product._id)}
                  aria-current={selected?._id === product._id ? "true" : undefined}
                  className={cn(
                    "rounded-md px-3 py-2 text-left text-sm transition-colors hover:bg-surface-muted",
                    selected?._id === product._id && "bg-accent font-medium text-accent-foreground hover:bg-accent",
                  )}
                >
                  <span className="block truncate">{product.name}</span>
                  <span className="block text-xs text-muted-foreground">
                    {typeLabel(product.insuranceType)}
                    {product.status === "archived" && " · archived"}
                  </span>
                </button>
              ))}
            </nav>
          </div>

          {selected ? (
            <ProductDetail key={selected._id + selected.updatedAt} product={selected} />
          ) : (
            <Card>
              <EmptyState icon={<Package />} title="No products yet" description="Create a product, then attach a form and a workflow so customers can claim." />
            </Card>
          )}
        </div>
      )}
      <NewProductDialog open={creating} onOpenChange={setCreating} onCreated={(id) => select(id)} />
    </>
  );
};

const ProductDetail = ({ product }: { product: Product }) => {
  // The tab lives in the URL, so saving (which refreshes the product) keeps you where you were
  const [params, setParams] = useSearchParams();
  const tab = params.get("tab") ?? "coverage";
  const accepting = product.status === "active" && product.formId && product.workflowId;
  return (
    <Card>
      <CardContent className="grid gap-4">
        <div className="flex flex-wrap items-center gap-2">
          <h2 className="text-base font-semibold">{product.name}</h2>
          <span className="text-xs text-muted-foreground">{product.code}</span>
          <Badge tone={accepting ? "success" : product.status === "archived" ? "neutral" : "warning"} className="ml-auto">
            {accepting ? "Accepting claims" : product.status === "archived" ? "Archived" : "Needs a form and a workflow"}
          </Badge>
        </div>
        <Tabs
          value={tab}
          onValueChange={(next) =>
            setParams(
              (current) => {
                const updated = new URLSearchParams(current);
                updated.set("tab", next);
                return updated;
              },
              { replace: true },
            )
          }
        >
          <TabsList>
            <TabsTrigger value="coverage">Coverage</TabsTrigger>
            <TabsTrigger value="eligibility">Eligibility</TabsTrigger>
            <TabsTrigger value="documents">Documents</TabsTrigger>
            <TabsTrigger value="form">Form</TabsTrigger>
            <TabsTrigger value="workflow">Workflow</TabsTrigger>
          </TabsList>
          <TabsContent value="coverage" className="pt-4">
            <CoverageTab product={product} />
          </TabsContent>
          <TabsContent value="eligibility" className="pt-4">
            <EligibilityTab product={product} />
          </TabsContent>
          <TabsContent value="documents" className="pt-4">
            <DocumentsTab product={product} />
          </TabsContent>
          <TabsContent value="form" className="pt-4">
            <FormTab product={product} />
          </TabsContent>
          <TabsContent value="workflow" className="pt-4">
            <WorkflowTab product={product} />
          </TabsContent>
        </Tabs>
      </CardContent>
    </Card>
  );
};

const NewProductDialog = ({ open, onOpenChange, onCreated }: { open: boolean; onOpenChange: (open: boolean) => void; onCreated: (id: string) => void }) => {
  const create = useCreateProduct();
  const [name, setName] = useState("");
  const [code, setCode] = useState("");
  const [insuranceType, setInsuranceType] = useState<InsuranceType>("vehicle");
  const [maxClaimAmount, setMax] = useState(10000);
  const codeValid = /^[A-Z0-9-]{2,20}$/.test(code);

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent title="New product" description="It starts with the standard eligibility rules. Attach a form and a workflow to start accepting claims.">
        <form
          className="grid gap-3"
          onSubmit={(event) => {
            event.preventDefault();
            create.mutate(
              { name: name.trim(), code, insuranceType, coverage: { maxClaimAmount } },
              {
                onSuccess: (product) => {
                  onOpenChange(false);
                  onCreated(product._id);
                },
              },
            );
          }}
        >
          {create.isError && <ErrorAlert message={errorMessage(create.error)} />}
          <Field id="np-name" label="Name" required>
            <Input id="np-name" value={name} onChange={(e) => setName(e.target.value)} autoFocus />
          </Field>
          <div className="grid gap-3 sm:grid-cols-2">
            <Field id="np-code" label="Code" required error={code && !codeValid ? "2–20 letters, numbers or hyphens" : undefined}>
              <Input id="np-code" value={code} onChange={(e) => setCode(e.target.value.toUpperCase())} placeholder="MOTOR-01" />
            </Field>
            <Field id="np-type" label="Insurance type">
              <Select id="np-type" value={insuranceType} onChange={(e) => setInsuranceType(e.target.value as InsuranceType)}>
                {INSURANCE_TYPES.map((t) => (
                  <option key={t} value={t}>
                    {typeLabel(t)}
                  </option>
                ))}
              </Select>
            </Field>
          </div>
          <Field id="np-max" label="Maximum claim amount">
            <Input id="np-max" type="number" min={1} value={maxClaimAmount} onChange={(e) => setMax(Number(e.target.value))} />
          </Field>
          <DialogFooter>
            <Button variant="outline" onClick={() => onOpenChange(false)}>
              Cancel
            </Button>
            <Button type="submit" disabled={name.trim().length < 2 || !codeValid || maxClaimAmount <= 0} loading={create.isPending}>
              Create product
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
};
