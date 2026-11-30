// The status payload without what only a service's details need: component lists and each probe behind a
// reachability cell. A third of the size, for the directory list and the home page.
export function summarize(payload) {
  return {...payload,
    services:payload.services.map(({components,...service})=>({...service,componentCount:Array.isArray(components)?components.length:0})),
    reach:payload.reach.map(entry=>({...entry,regions:Object.fromEntries(Object.entries(entry.regions)
      .map(([region,{results,...cell}])=>[region,cell]))})),
  };
}
