export type ParentRequests = {season?:number} & Record<"quota"|"password"|"shop"|"wishes"|"activities",number>;
export const emptyRequests:ParentRequests={quota:0,password:0,shop:0,wishes:0,activities:0};
export function requestTotal(counts:ParentRequests){
  return counts.quota+counts.password+counts.shop+counts.wishes+counts.activities+(counts.season||0);
}
