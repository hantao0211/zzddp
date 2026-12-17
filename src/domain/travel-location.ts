export type TravelCity=[number,number,string,string];

// The public gazetteer uses thousandths of a degree. Do not persist the device coordinates.
export function nearbyCity(cities:TravelCity[],latitude:number,longitude:number){
 if(!(Math.abs(latitude)<=90&&Math.abs(longitude)<=180))return;
 const eastScale=Math.cos(latitude*Math.PI/180);
 let closest:TravelCity|undefined,limit=25**2;
 for(const city of cities){
  const north=(city[0]/1000-latitude)*111.2;
  if(Math.abs(north)>25)continue;
  const delta=Math.abs(city[1]/1000-longitude);
  const east=Math.min(delta,360-delta)*111.2*eastScale;
  const distance=north*north+east*east;
  if(distance<limit){closest=city;limit=distance}
 }
 if(!closest)return;
 const [,,code,name]=closest;
 const region=typeof Intl.DisplayNames==="function"?new Intl.DisplayNames("zh-CN",{type:"region"}).of(code):code;
 return region===name?name:region+" · "+name;
}
