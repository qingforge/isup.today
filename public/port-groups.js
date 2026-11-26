export const portGroups = {
  common: [[21,'FTP'],[22,'SSH'],[25,'SMTP'],[53,'DNS'],[80,'HTTP'],[110,'POP3'],[143,'IMAP'],[443,'HTTPS'],
    [465,'SMTPS'],[587,'Submission'],[993,'IMAPS'],[995,'POP3S'],[3306,'MySQL'],[3389,'RDP'],
    [5432,'PostgreSQL'],[6379,'Redis'],[8080,'scanAltHttp'],[8443,'scanAltHttps']],
  web: [[80,'HTTP'],[443,'HTTPS'],[8080,'scanAltHttp'],[8443,'scanAltHttps'],[8880,'scanAltHttp'],
    [2052,'HTTP'],[2053,'HTTPS'],[2082,'HTTP'],[2083,'HTTPS'],[2086,'HTTP'],[2087,'HTTPS'],[2095,'HTTP'],[2096,'HTTPS']],
  remote: [[22,'SSH'],[23,'Telnet'],[3389,'RDP'],[5900,'VNC'],[5985,'WinRM']],
  db: [[1433,'SQL Server'],[3306,'MySQL'],[5432,'PostgreSQL'],[6379,'Redis'],[9200,'Elasticsearch'],[27017,'MongoDB']],
};
export const portScanId=/^[a-f0-9]{32}$/;
export const maxPortsPerScan=20;
