export type LedgerEntry={id:string;date:string;points:number;label:string;kind:string};
export type ReadingLedgerPage={items:LedgerEntry[];page:number;pageSize:number;pages:number;total:number;anchor:number};
