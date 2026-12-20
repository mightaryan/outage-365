/**
 * Verified B2B Tech Service Providers & Enterprise Infrastructure Companies
 * (Cloud, Data Centers, Semiconductors, Cybersecurity, DevOps, Observability,
 * Enterprise SaaS, B2B APIs, Telecom Backbones & Payment Infrastructure).
 *
 * Tuple format:
 *   [id, name, shortName, category, accent, feedUrl, statusPageUrl, logoDomain, keywords?, feedType?]
 */

const SECTOR_SUBSERVICES = {
  'Big Tech & Cloud': [
    { id: 'control-plane', name: 'Cloud Control Plane & Portal', group: 'Core Edge' },
    { id: 'identity', name: 'Enterprise SSO & IAM Gateway', group: 'Identity' },
    { id: 'api', name: 'Partner & Infrastructure APIs', group: 'APIs' },
    { id: 'edge', name: 'Global Network & Edge Nodes', group: 'Networking' },
  ],
  'AI & LLMs': [
    { id: 'platform', name: 'Enterprise AI Platform & Console', group: 'AI Platform' },
    { id: 'inference', name: 'Model Serving & Data Foundry', group: 'Inference' },
    { id: 'auth', name: 'Workspace Auth & Key Management', group: 'Identity' },
  ],
  'Developer & Data': [
    { id: 'console', name: 'Cloud Console & Control Plane', group: 'Core Platform' },
    { id: 'ingest', name: 'Data Ingestion & Query Engine', group: 'Data Pipeline' },
    { id: 'api', name: 'REST / GraphQL & SDK APIs', group: 'APIs' },
  ],
  'Cybersecurity & IT': [
    { id: 'cloud-console', name: 'Security Cloud & Policy Console', group: 'Control Plane' },
    { id: 'agents', name: 'Endpoint / Zero-Trust Gateways', group: 'Edge Protection' },
    { id: 'telemetry', name: 'SIEM, Threat Intel & Webhooks', group: 'Telemetry' },
    { id: 'sso', name: 'Enterprise Identity & Provisioning', group: 'Identity' },
  ],
  'Comms & SaaS': [
    { id: 'web-app', name: 'SaaS Web App & Customer Portal', group: 'Core App' },
    { id: 'sso', name: 'Enterprise SSO & Directory Sync', group: 'Identity' },
    { id: 'api', name: 'REST APIs & Webhook Events', group: 'Integration' },
  ],
  'Payments & Infra': [
    { id: 'gateway', name: 'Payment / Tax Processing Gateway', group: 'Processing' },
    { id: 'webhooks', name: 'Webhooks, Billing & Ledger API', group: 'Developer API' },
    { id: 'settlement', name: 'Merchant Portal & Clearing Rails', group: 'Settlement' },
    { id: 'auth', name: 'Merchant SSO & Key Vault', group: 'Security' },
  ],
};

// Every endpoint verified HTTP 200 or full Atlassian Statuspage v2 JSON
const B2B_TECH_RAW = [
  // ---- Enterprise Cloud, Compute Infra, Data Centers & Internet Backbones ----
  ['ibm', 'IBM Cloud & Watson', 'IBM', 'Big Tech & Cloud', '#1f70c1', 'https://cloud.ibm.com/status', 'https://cloud.ibm.com/status', 'ibm.com', ['ibm', 'ibm cloud', 'watsonx', 'redhat']],
  ['oracle', 'Oracle Cloud Infrastructure', 'Oracle', 'Big Tech & Cloud', '#f80000', 'https://ocistatus.oraclecloud.com/', 'https://ocistatus.oraclecloud.com/', 'oracle.com', ['oracle', 'oci', 'netsuite', 'oracle cloud']],
  ['redhat', 'Red Hat Cloud Services', 'Red Hat', 'Big Tech & Cloud', '#ee0000', 'https://status.redhat.com/api/v2/summary.json', 'https://status.redhat.com/', 'redhat.com', ['red hat', 'openshift', 'ansible', 'rhel'], 'statuspage'],
  ['canonical', 'Canonical Ubuntu Cloud', 'Canonical', 'Big Tech & Cloud', '#e95420', 'https://canonical.com/', 'https://status.canonical.com/', 'canonical.com', ['canonical', 'ubuntu', 'landscape']],
  ['broadcom', 'Broadcom & VMware Cloud', 'Broadcom', 'Big Tech & Cloud', '#cc092f', 'https://www.broadcom.com/', 'https://www.broadcom.com/', 'broadcom.com', ['broadcom', 'vmware', 'vsphere', 'tanzu']],
  ['hpe', 'HPE GreenLake & Aruba', 'HPE', 'Big Tech & Cloud', '#01a982', 'https://www.hpe.com/', 'https://www.hpe.com/', 'hpe.com', ['hpe', 'aruba', 'greenlake']],
  ['dell', 'Dell Technologies Cloud & APEX', 'Dell', 'Big Tech & Cloud', '#007db8', 'https://www.dell.com/', 'https://www.dell.com/', 'dell.com', ['dell', 'emc', 'apex', 'powerstore']],
  ['hp', 'HP Enterprise Services', 'HP', 'Big Tech & Cloud', '#0096d6', 'https://www.hp.com/', 'https://www.hp.com/', 'hp.com', ['hp', 'managed print', 'workforce solutions']],
  ['rackspace', 'Rackspace Technology', 'Rackspace', 'Big Tech & Cloud', '#c40022', 'https://www.rackspace.com/', 'https://status.rackspace.com/', 'rackspace.com', ['rackspace', 'managed cloud']],
  ['ovhcloud', 'OVHcloud Infrastructure', 'OVHcloud', 'Big Tech & Cloud', '#000e9c', 'https://www.ovhcloud.com/', 'https://www.ovhcloud.com/', 'ovhcloud.com', ['ovh', 'ovhcloud', 'bare metal']],
  ['fastly', 'Fastly Edge Cloud & CDN', 'Fastly', 'Big Tech & Cloud', '#ff282d', 'https://www.fastly.com/', 'https://www.fastlystatus.com/', 'fastly.com', ['fastly', 'cdn', 'compute@edge', 'waf']],
  ['equinix', 'Equinix Data Centers & Metal', 'Equinix', 'Big Tech & Cloud', '#ed1c24', 'https://www.equinix.com/', 'https://www.equinix.com/', 'equinix.com', ['equinix', 'colocation', 'metal', 'fabric']],
  ['digitalrealty', 'Digital Realty Data Centers', 'Digital Realty', 'Big Tech & Cloud', '#005596', 'https://www.digitalrealty.com/', 'https://www.digitalrealty.com/', 'digitalrealty.com', ['digital realty', 'interxion', 'colocation']],
  ['crowncastle', 'Crown Castle Fiber & Edge', 'Crown Castle', 'Big Tech & Cloud', '#005a9c', 'https://www.crowncastle.com/', 'https://www.crowncastle.com/', 'crowncastle.com', ['crown castle', 'enterprise fiber']],
  ['att', 'AT&T Business & Fiber Backbone', 'AT&T', 'Big Tech & Cloud', '#00a8e0', 'https://www.att.com/', 'https://www.att.com/', 'att.com', ['att', 'at&t', 'enterprise fiber', 'sip']],
  ['verizon', 'Verizon Business & Enterprise', 'Verizon', 'Big Tech & Cloud', '#cd040b', 'https://www.verizon.com/', 'https://www.verizon.com/', 'verizon.com', ['verizon', 'business internet', 'backbone']],
  ['lumen', 'Lumen Technologies Backbone', 'Lumen', 'Big Tech & Cloud', '#007cbb', 'https://www.lumen.com/', 'https://www.lumen.com/', 'lumen.com', ['lumen', 'centurylink', 'level3', 'ip transit']],
  ['verisign', 'Verisign Root DNS Infrastructure', 'Verisign', 'Big Tech & Cloud', '#0060a9', 'https://www.verisign.com/', 'https://www.verisign.com/', 'verisign.com', ['verisign', '.com', '.net', 'root dns']],
  ['godaddy', 'GoDaddy DNS & Pro Hosting', 'GoDaddy', 'Big Tech & Cloud', '#1bdbdb', 'https://status.godaddy.com/', 'https://status.godaddy.com/', 'godaddy.com', ['godaddy', 'domains', 'dns', 'hosting']],
  ['supermicro', 'Supermicro AI & Cloud Systems', 'Supermicro', 'Big Tech & Cloud', '#004b87', 'https://www.supermicro.com/', 'https://www.supermicro.com/', 'supermicro.com', ['supermicro', 'smci', 'ai servers']],
  ['intel', 'Intel Foundry & Data Center', 'Intel', 'Big Tech & Cloud', '#0068b5', 'https://www.intel.com/', 'https://www.intel.com/', 'intel.com', ['intel', 'xeon', 'gaudi', 'foundry']],
  ['amd', 'AMD EPYC & Instinct AI', 'AMD', 'Big Tech & Cloud', '#ed1c24', 'https://www.amd.com/', 'https://www.amd.com/', 'amd.com', ['amd', 'epyc', 'rocm', 'instinct']],
  ['qualcomm', 'Qualcomm Cloud & Connectivity', 'Qualcomm', 'Big Tech & Cloud', '#3253dc', 'https://www.qualcomm.com/', 'https://www.qualcomm.com/', 'qualcomm.com', ['qualcomm', 'snapdragon', 'iot cloud']],
  ['micron', 'Micron Enterprise Memory', 'Micron', 'Big Tech & Cloud', '#005eb8', 'https://www.micron.com/', 'https://www.micron.com/', 'micron.com', ['micron', 'hbm', 'enterprise ssd']],
  ['marvell', 'Marvell Cloud Silicon', 'Marvell', 'Big Tech & Cloud', '#c8102e', 'https://www.marvell.com/', 'https://www.marvell.com/', 'marvell.com', ['marvell', 'dpu', 'data center switches']],
  ['appliedmaterials', 'Applied Materials Fab Systems', 'Applied', 'Big Tech & Cloud', '#0071bc', 'https://www.appliedmaterials.com/', 'https://www.appliedmaterials.com/', 'appliedmaterials.com', ['applied materials', 'semiconductor software']],
  ['kla', 'KLA Process Control', 'KLA', 'Big Tech & Cloud', '#005596', 'https://www.kla.com/', 'https://www.kla.com/', 'kla.com', ['kla', 'semiconductor telemetry']],
  ['ti', 'Texas Instruments Embedded', 'TI', 'Big Tech & Cloud', '#cc0000', 'https://www.ti.com/', 'https://www.ti.com/', 'ti.com', ['texas instruments', 'ti.com']],
  ['analog', 'Analog Devices Telemetry', 'Analog', 'Big Tech & Cloud', '#0067b9', 'https://investor.analog.com/', 'https://www.analog.com/', 'analog.com', ['analog devices', 'adi']],
  ['synopsys', 'Synopsys Cloud EDA & AppSec', 'Synopsys', 'Big Tech & Cloud', '#5d2d8e', 'https://www.synopsys.com/', 'https://www.synopsys.com/', 'synopsys.com', ['synopsys', 'eda', 'coverity']],
  ['arista', 'Arista Networks CloudEOS', 'Arista', 'Big Tech & Cloud', '#005596', 'https://www.arista.com/', 'https://www.arista.com/', 'arista.com', ['arista', 'eos', 'cloudvision']],
  ['juniper', 'Juniper Mist & Networking', 'Juniper', 'Big Tech & Cloud', '#84b135', 'https://www.juniper.net/', 'https://www.juniper.net/', 'juniper.net', ['juniper', 'mist ai', 'routing']],

  // ---- Enterprise AI & Data Platforms ----
  ['palantir', 'Palantir AIP & Foundry', 'Palantir', 'AI & LLMs', '#1e293b', 'https://www.palantir.com/', 'https://www.palantir.com/', 'palantir.com', ['palantir', 'aip', 'foundry', 'gotham']],
  ['gong', 'Gong Revenue AI Platform', 'Gong', 'AI & LLMs', '#7c3aed', 'https://status.gong.io/api/v2/summary.json', 'https://status.gong.io/', 'gong.io', ['gong', 'revenue intelligence', 'call ai'], 'statuspage'],

  // ---- B2B Developer, CI/CD, Data, Storage & Observability ----
  ['jfrog', 'JFrog Artifactory & DevOps', 'JFrog', 'Developer & Data', '#40be46', 'https://status.jfrog.io/api/v2/summary.json', 'https://status.jfrog.io/', 'jfrog.com', ['jfrog', 'artifactory', 'xray'], 'statuspage'],
  ['buildkite', 'Buildkite CI/CD Pipelines', 'Buildkite', 'Developer & Data', '#14cc80', 'https://www.buildkitestatus.com/api/v2/summary.json', 'https://www.buildkitestatus.com/', 'buildkite.com', ['buildkite', 'ci', 'runners'], 'statuspage'],
  ['temporal', 'Temporal Cloud Workflows', 'Temporal', 'Developer & Data', '#111827', 'https://status.temporal.io/api/v2/summary.json', 'https://status.temporal.io/', 'temporal.io', ['temporal', 'durable execution', 'workflows'], 'statuspage'],
  ['doppler', 'Doppler SecretsOps', 'Doppler', 'Developer & Data', '#0070f3', 'https://status.doppler.com/api/v2/summary.json', 'https://status.doppler.com/', 'doppler.com', ['doppler', 'secrets manager', 'env'], 'statuspage'],
  ['cockroachlabs', 'CockroachDB Cloud', 'CockroachDB', 'Developer & Data', '#6933ff', 'https://status.cockroachlabs.cloud/api/v2/summary.json', 'https://status.cockroachlabs.cloud/', 'cockroachlabs.com', ['cockroachdb', 'distributed sql'], 'statuspage'],
  ['databricks', 'Databricks Data Intelligence', 'Databricks', 'Developer & Data', '#ff3621', 'https://www.databricks.com/', 'https://status.databricks.com/', 'databricks.com', ['databricks', 'spark', 'delta lake', 'unity catalog']],
  ['datadog', 'Datadog Cloud Monitoring', 'Datadog', 'Developer & Data', '#632ca6', 'https://www.datadoghq.com/', 'https://status.datadoghq.com/', 'datadoghq.com', ['datadog', 'apm', 'logs', 'synthetics']],
  ['dynatrace', 'Dynatrace Observability', 'Dynatrace', 'Developer & Data', '#1496ff', 'https://www.dynatrace.com/', 'https://www.dynatrace.com/', 'dynatrace.com', ['dynatrace', 'apm', 'observability']],
  ['splunk', 'Splunk Cloud & SIEM', 'Splunk', 'Developer & Data', '#e20082', 'https://www.splunk.com/', 'https://status.splunk.com/', 'splunk.com', ['splunk', 'logs', 'siem', 'observability']],
  ['pagerduty', 'PagerDuty Incident Response', 'PagerDuty', 'Developer & Data', '#06ac38', 'https://www.pagerduty.com/', 'https://status.pagerduty.com/', 'pagerduty.com', ['pagerduty', 'on-call', 'alerts']],
  ['redis', 'Redis Enterprise Cloud', 'Redis', 'Developer & Data', '#dc382d', 'https://redis.io/', 'https://status.redis.io/', 'redis.io', ['redis', 'cache', 'vector db']],
  ['neon', 'Neon Serverless Postgres', 'Neon', 'Developer & Data', '#00e599', 'https://neon.tech/', 'https://neonstatus.com/', 'neon.tech', ['neon', 'serverless postgres', 'branches']],
  ['railway', 'Railway Cloud Deployments', 'Railway', 'Developer & Data', '#0b0d0e', 'https://railway.com/', 'https://status.railway.com/', 'railway.com', ['railway', 'hosting', 'containers']],
  ['backblaze', 'Backblaze B2 Cloud Storage', 'Backblaze', 'Developer & Data', '#e21e29', 'https://www.backblaze.com/', 'https://status.backblaze.com/', 'backblaze.com', ['backblaze', 'b2 storage', 's3 api']],
  ['algolia', 'Algolia Search & Discovery API', 'Algolia', 'Developer & Data', '#003dff', 'https://www.algolia.com/', 'https://status.algolia.com/', 'algolia.com', ['algolia', 'search api', 'instantsearch']],
  ['cloudera', 'Cloudera Data Platform', 'Cloudera', 'Developer & Data', '#f96702', 'https://www.cloudera.com/', 'https://www.cloudera.com/', 'cloudera.com', ['cloudera', 'cdp', 'data lake']],
  ['teradata', 'Teradata VantageCloud', 'Teradata', 'Developer & Data', '#f37440', 'https://www.teradata.com/', 'https://www.teradata.com/', 'teradata.com', ['teradata', 'vantage', 'analytics']],
  ['netapp', 'NetApp Enterprise Data Storage', 'NetApp', 'Developer & Data', '#0067c5', 'https://www.netapp.com/', 'https://www.netapp.com/', 'netapp.com', ['netapp', 'ontap', 'cloud volumes']],
  ['purestorage', 'Pure Storage FlashArray & Portworx', 'Pure Storage', 'Developer & Data', '#fe5000', 'https://www.purestorage.com/', 'https://www.purestorage.com/', 'purestorage.com', ['pure storage', 'portworx', 'evergreen']],
  ['autodesk', 'Autodesk Platform Services', 'Autodesk', 'Developer & Data', '#0696d7', 'https://health.autodesk.com/', 'https://health.autodesk.com/', 'autodesk.com', ['autodesk', 'aps', 'bim 360', 'autocad']],
  ['ptc', 'PTC Windchill & ThingWorx IoT', 'PTC', 'Developer & Data', '#00a94f', 'https://www.ptc.com/', 'https://www.ptc.com/', 'ptc.com', ['ptc', 'thingworx', 'onshape', 'plm']],
  ['trimble', 'Trimble Connect & Cloud APIs', 'Trimble', 'Developer & Data', '#005f9e', 'https://www.trimble.com/', 'https://www.trimble.com/', 'trimble.com', ['trimble', 'sketchup', 'geospatial']],

  // ---- Cybersecurity, Zero Trust, Networking & Enterprise IT Services ----
  ['snyk', 'Snyk Developer Security', 'Snyk', 'Cybersecurity & IT', '#4c4a73', 'https://status.snyk.io/api/v2/summary.json', 'https://status.snyk.io/', 'snyk.io', ['snyk', 'appsec', 'container scan'], 'statuspage'],
  ['tailscale', 'Tailscale Mesh VPN', 'Tailscale', 'Cybersecurity & IT', '#24292e', 'https://status.tailscale.com/api/v2/summary.json', 'https://status.tailscale.com/', 'tailscale.com', ['tailscale', 'wireguard', 'vpn', 'acls'], 'statuspage'],
  ['crowdstrike', 'CrowdStrike Falcon Cloud', 'CrowdStrike', 'Cybersecurity & IT', '#e01e5a', 'https://www.crowdstrike.com/', 'https://www.crowdstrike.com/', 'crowdstrike.com', ['crowdstrike', 'falcon', 'edr', 'xdr']],
  ['paloalto', 'Palo Alto Networks Prisma Cloud', 'Palo Alto', 'Cybersecurity & IT', '#fa582d', 'https://www.paloaltonetworks.com/', 'https://www.paloaltonetworks.com/', 'paloaltonetworks.com', ['palo alto networks', 'prisma', 'cortex']],
  ['fortinet', 'Fortinet FortiCloud', 'Fortinet', 'Cybersecurity & IT', '#ee3124', 'https://www.fortinet.com/', 'https://www.fortinet.com/', 'fortinet.com', ['fortinet', 'fortigate', 'fortisase']],
  ['zscaler', 'Zscaler Zero Trust Exchange', 'Zscaler', 'Cybersecurity & IT', '#0073ea', 'https://www.zscaler.com/', 'https://www.zscaler.com/', 'zscaler.com', ['zscaler', 'zia', 'zpa', 'zero trust']],
  ['f5', 'F5 Distributed Cloud & NGINX', 'F5', 'Cybersecurity & IT', '#e4002b', 'https://www.f5.com/', 'https://www.f5.com/', 'f5.com', ['f5', 'nginx', 'big-ip', 'waf']],
  ['veeam', 'Veeam Data Cloud & Backup', 'Veeam', 'Cybersecurity & IT', '#00b336', 'https://www.veeam.com/', 'https://www.veeam.com/', 'veeam.com', ['veeam', 'cloud backup', 'replication']],
  ['rubrik', 'Rubrik Security Cloud', 'Rubrik', 'Cybersecurity & IT', '#00b4cc', 'https://www.rubrik.com/', 'https://www.rubrik.com/', 'rubrik.com', ['rubrik', 'zero trust backup']],
  ['accenture', 'Accenture Managed Cloud & IT', 'Accenture', 'Cybersecurity & IT', '#a100ff', 'https://www.accenture.com/', 'https://www.accenture.com/', 'accenture.com', ['accenture', 'cloud first', 'it services']],
  ['cognizant', 'Cognizant Enterprise IT', 'Cognizant', 'Cybersecurity & IT', '#0033a0', 'https://www.cognizant.com/', 'https://www.cognizant.com/', 'cognizant.com', ['cognizant', 'it outsourcing']],
  ['dxc', 'DXC Technology Cloud Ops', 'DXC', 'Cybersecurity & IT', '#5f249f', 'https://dxc.com/', 'https://dxc.com/', 'dxc.com', ['dxc', 'managed it']],
  ['cdw', 'CDW Enterprise IT Solutions', 'CDW', 'Cybersecurity & IT', '#cc0000', 'https://www.cdw.com/', 'https://www.cdw.com/', 'cdw.com', ['cdw', 'it infrastructure']],
  ['leidos', 'Leidos Cyber & Cloud Systems', 'Leidos', 'Cybersecurity & IT', '#502d7f', 'https://www.leidos.com/', 'https://www.leidos.com/', 'leidos.com', ['leidos', 'enterprise systems']],
  ['saic', 'SAIC Digital Engineering', 'SAIC', 'Cybersecurity & IT', '#00629b', 'https://www.saic.com/', 'https://www.saic.com/', 'saic.com', ['saic', 'cloud migration']],
  ['boozallen', 'Booz Allen Cyber & AI', 'Booz Allen', 'Cybersecurity & IT', '#00807a', 'https://www.boozallen.com/', 'https://www.boozallen.com/', 'boozallen.com', ['booz allen', 'cybersecurity']],
  ['motorolasolutions', 'Motorola Solutions Command Cloud', 'Motorola', 'Cybersecurity & IT', '#00263a', 'https://www.motorolasolutions.com/', 'https://www.motorolasolutions.com/', 'motorolasolutions.com', ['motorola', 'dispatch cloud', 'enterprise security']],
  ['zebra', 'Zebra Enterprise IoT & Telemetry', 'Zebra', 'Cybersecurity & IT', '#111827', 'https://www.zebra.com/', 'https://www.zebra.com/', 'zebra.com', ['zebra', 'enterprise iot', 'rfid cloud']],

  // ---- B2B SaaS, APIs, Analytics, CDP, CRM & Workflow Automation ----
  ['segment', 'Twilio Segment CDP', 'Segment', 'Comms & SaaS', '#52bd94', 'https://status.segment.com/api/v2/summary.json', 'https://status.segment.com/', 'segment.com', ['segment', 'cdp', 'events api'], 'statuspage'],
  ['zapier', 'Zapier Automation Platform', 'Zapier', 'Comms & SaaS', '#ff4a00', 'https://status.zapier.com/api/v2/summary.json', 'https://status.zapier.com/', 'zapier.com', ['zapier', 'webhooks', 'automation'], 'statuspage'],
  ['mixpanel', 'Mixpanel Product Analytics', 'Mixpanel', 'Comms & SaaS', '#7856ff', 'https://www.mixpanelstatus.com/api/v2/summary.json', 'https://www.mixpanelstatus.com/', 'mixpanel.com', ['mixpanel', 'analytics', 'events'], 'statuspage'],
  ['braze', 'Braze Customer Engagement API', 'Braze', 'Comms & SaaS', '#801dd6', 'https://braze.statuspage.io/api/v2/summary.json', 'https://braze.statuspage.io/', 'braze.com', ['braze', 'push', 'messaging api'], 'statuspage'],
  ['cisco', 'Cisco Webex & Meraki Cloud', 'Cisco', 'Comms & SaaS', '#049fd9', 'https://www.cisco.com/', 'https://status.webex.com/', 'cisco.com', ['cisco', 'webex', 'meraki', 'duo']],
  ['salesforce', 'Salesforce Trust Cloud', 'Salesforce', 'Comms & SaaS', '#00a1e0', 'https://api.status.salesforce.com/v1/instances/status/preview?childProducts=false', 'https://status.salesforce.com/', 'salesforce.com', ['salesforce', 'crm', 'mulesoft', 'tableau']],
  ['sap', 'SAP Business Technology Platform', 'SAP', 'Comms & SaaS', '#008fd3', 'https://www.sap.com/', 'https://status.sap.com/', 'sap.com', ['sap', 's4hana', 'btp', 'concur', 'ariba']],
  ['workday', 'Workday Enterprise Cloud', 'Workday', 'Comms & SaaS', '#0875e1', 'https://www.workday.com/', 'https://www.workday.com/', 'workday.com', ['workday', 'hcm', 'erp', 'finance']],
  ['servicenow', 'ServiceNow Now Platform', 'ServiceNow', 'Comms & SaaS', '#81b5a1', 'https://www.servicenow.com/', 'https://www.servicenow.com/', 'servicenow.com', ['servicenow', 'itsm', 'workflows']],
  ['zendesk', 'Zendesk Support & Sunshine API', 'Zendesk', 'Comms & SaaS', '#03363d', 'https://www.zendesk.com/', 'https://status.zendesk.com/', 'zendesk.com', ['zendesk', 'ticketing', 'helpdesk api']],
  ['intercom', 'Intercom Messenger Platform', 'Intercom', 'Comms & SaaS', '#1f8ded', 'https://www.intercom.com/', 'https://www.intercomstatus.com/', 'intercom.com', ['intercom', 'fin ai', 'messenger']],
  ['amplitude', 'Amplitude Digital Analytics', 'Amplitude', 'Comms & SaaS', '#1d61f2', 'https://amplitude.com/', 'https://status.amplitude.com/', 'amplitude.com', ['amplitude', 'telemetry', 'experiment']],
  ['sendbird', 'Sendbird In-App Chat API', 'Sendbird', 'Comms & SaaS', '#6211c8', 'https://sendbird.com/', 'https://status.sendbird.com/', 'sendbird.com', ['sendbird', 'chat api', 'calls']],
  ['ringcentral', 'RingCentral Cloud UCaaS API', 'RingCentral', 'Comms & SaaS', '#ff7a00', 'https://status.ringcentral.com/', 'https://status.ringcentral.com/', 'ringcentral.com', ['ringcentral', 'ucaas', 'sip']],
  ['docusign', 'DocuSign eSignature API', 'DocuSign', 'Comms & SaaS', '#4c00ff', 'https://www.docusign.com/', 'https://status.docusign.com/', 'docusign.com', ['docusign', 'esignature', 'clm']],
  ['adp', 'ADP Payroll & HCM APIs', 'ADP', 'Comms & SaaS', '#d0271d', 'https://www.adp.com/', 'https://www.adp.com/', 'adp.com', ['adp', 'workforce now', 'payroll api']],
  ['paychex', 'Paychex Flex B2B SaaS', 'Paychex', 'Comms & SaaS', '#004b8d', 'https://www.paychex.com/', 'https://www.paychex.com/', 'paychex.com', ['paychex', 'hr software']],
  ['intuit', 'Intuit QuickBooks API', 'Intuit', 'Comms & SaaS', '#2ca01c', 'https://www.intuit.com/', 'https://www.intuit.com/', 'intuit.com', ['intuit', 'quickbooks online', 'mailchimp']],
  ['workiva', 'Workiva Connected Reporting Cloud', 'Workiva', 'Comms & SaaS', '#66b933', 'https://investor.workiva.com/', 'https://www.workiva.com/', 'workiva.com', ['workiva', 'esg', 'sec cloud']],
  ['zoominfo', 'ZoomInfo B2B RevOS API', 'ZoomInfo', 'Comms & SaaS', '#00d285', 'https://www.zoominfo.com/', 'https://www.zoominfo.com/', 'zoominfo.com', ['zoominfo', 'enrichment api']],
  ['checkr', 'Checkr Background Check API', 'Checkr', 'Comms & SaaS', '#0068ff', 'https://checkr.com/', 'https://status.checkr.com/', 'checkr.com', ['checkr', 'webhooks', 'screening api']],
  ['sabre', 'Sabre B2B Travel & GDS APIs', 'Sabre', 'Comms & SaaS', '#e50000', 'https://www.sabre.com/', 'https://www.sabre.com/', 'sabre.com', ['sabre', 'gds', 'airline tech']],

  // ---- B2B Payment Rails, Tax, Billing & Banking Infrastructure ----
  ['avalara', 'Avalara Tax Compliance API', 'Avalara', 'Payments & Infra', '#ff6600', 'https://status.avalara.com/api/v2/summary.json', 'https://status.avalara.com/', 'avalara.com', ['avalara', 'avatax', 'tax api'], 'statuspage'],
  ['chargebee', 'Chargebee Subscription Billing', 'Chargebee', 'Payments & Infra', '#ff6600', 'https://status.chargebee.com/api/v2/summary.json', 'https://status.chargebee.com/', 'chargebee.com', ['chargebee', 'billing api', 'checkout'], 'statuspage'],
  ['recurly', 'Recurly Subscription Platform', 'Recurly', 'Payments & Infra', '#4f0c52', 'https://status.recurly.com/api/v2/summary.json', 'https://status.recurly.com/', 'recurly.com', ['recurly', 'billing webhooks'], 'statuspage'],
  ['adyen', 'Adyen Payment Gateway API', 'Adyen', 'Payments & Infra', '#0abf53', 'https://www.adyen.com/', 'https://status.adyen.com/', 'adyen.com', ['adyen', 'checkout api', 'issuing']],
  ['visa', 'Visa Developer & VisaNet', 'Visa', 'Payments & Infra', '#1a1f71', 'https://www.visa.com/', 'https://www.visa.com/', 'visa.com', ['visa', 'visanet', 'cybersource']],
  ['mastercard', 'Mastercard Payment Gateway', 'Mastercard', 'Payments & Infra', '#eb001b', 'https://www.mastercard.us/', 'https://www.mastercard.us/', 'mastercard.us', ['mastercard', 'mpgs', 'gateway']],
  ['fiserv', 'Fiserv (Clover & CardConnect)', 'Fiserv', 'Payments & Infra', '#ff6600', 'https://www.fiserv.com/', 'https://www.fiserv.com/', 'fiserv.com', ['fiserv', 'clover', 'cardconnect', 'first data']],
  ['fis', 'FIS Global & Worldpay Rails', 'FIS', 'Payments & Infra', '#50e638', 'https://www.fisglobal.com/', 'https://www.fisglobal.com/', 'fisglobal.com', ['fis', 'worldpay', 'core banking']],
  ['globalpayments', 'Global Payments & TSYS API', 'GlobalPay', 'Payments & Infra', '#0033a0', 'https://investors.globalpayments.com/', 'https://investors.globalpayments.com/', 'globalpayments.com', ['global payments', 'tsys', 'heartland']],
  ['jackhenry', 'Jack Henry & Banno Platform', 'Jack Henry', 'Payments & Infra', '#005696', 'https://ir.jackhenry.com/', 'https://www.jackhenry.com/', 'jackhenry.com', ['jack henry', 'banno', 'banking api']],
];

export function buildB2BTechEntries(spHelper) {
  return B2B_TECH_RAW.map(([id, name, shortName, category, accent, feedUrl, statusPageUrl, logoDomain, keywords = [], feedType = 'http-probe']) =>
    spHelper({
      id,
      name,
      shortName,
      category,
      accent,
      feedType,
      feedUrl,
      statusPageUrl,
      logoDomain,
      keywords: [shortName.toLowerCase(), name.toLowerCase(), ...keywords],
      baselineSubServices: SECTOR_SUBSERVICES[category] || SECTOR_SUBSERVICES['Comms & SaaS'],
    })
  );
}
