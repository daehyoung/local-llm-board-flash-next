import { DEFAULT_TEST_PGDATABASE } from '../src/config';

// 각 테스트 파일 전에 PGDATABASE를 테스트 DB로 바꾼다(00-overview §7).
// pg와 repositories는 이 값을 그대로 읽으므로 개발용 DB(board)를 건드리지 않는다.
process.env.PGDATABASE = process.env.TEST_PGDATABASE ?? DEFAULT_TEST_PGDATABASE;
