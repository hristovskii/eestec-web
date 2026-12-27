import { createMockSampleContentRepository } from './sample-content.mock';
import { describeSampleContentRepository } from './sample-content.repository.contract';

describeSampleContentRepository('mock', createMockSampleContentRepository);
